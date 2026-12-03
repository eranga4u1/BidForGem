import { Link, useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { GoogleLoginButton } from "@/components/GoogleLoginButton";
import { GemApiError, useAuth } from "@/lib/auth";
import { authStyles as s } from "@/lib/auth-styles";
import { PRIVACY_POLICY_URL } from "@/lib/config";
import { theme } from "@/lib/theme";

export default function RegisterScreen(): React.ReactElement {
  const router = useRouter();
  const { register } = useAuth();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [emailTaken, setEmailTaken] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(): Promise<void> {
    setError(null);
    setEmailTaken(false);
    setBusy(true);
    try {
      await register(name.trim(), email.trim(), password, phone.trim() || undefined);
      router.back();
    } catch (err) {
      if (err instanceof GemApiError && err.code === "EMAIL_IN_USE") {
        setEmailTaken(true);
        setError("You already have an account with this email.");
      } else {
        const detail =
          err instanceof GemApiError && Array.isArray(err.details)
            ? (err.details[0] as { message?: string })?.message
            : undefined;
        setError(detail ?? "Couldn’t create the account. Please try again.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAwareScrollView
      style={{ flex: 1, backgroundColor: theme.bg }}
      contentContainerStyle={{ flexGrow: 1, justifyContent: "center", padding: 20 }}
      keyboardShouldPersistTaps="handled"
      bottomOffset={24}
    >
      <View style={s.card}>
        <Text style={s.title}>Create your account</Text>
        <Text style={s.label}>Name</Text>
        <TextInput
          style={s.input}
          value={name}
          onChangeText={setName}
          placeholder="Your name"
          placeholderTextColor={theme.faint}
        />
        <Text style={s.label}>Email</Text>
        <TextInput
          style={s.input}
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
          placeholder="you@example.com"
          placeholderTextColor={theme.faint}
        />
        <Text style={s.label}>Contact number (optional — needed to sell)</Text>
        <TextInput
          style={s.input}
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
          autoComplete="tel"
          placeholder="077 123 4567"
          placeholderTextColor={theme.faint}
        />
        <Text style={s.label}>
          Signed-in buyers can see your number on your published listings.
        </Text>
        <Text style={s.label}>Password</Text>
        <TextInput
          style={s.input}
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          placeholder="At least 8 characters"
          placeholderTextColor={theme.faint}
        />
        {error && <Text style={s.error}>{error}</Text>}
        {emailTaken ? (
          <Pressable onPress={() => router.replace("/login")}>
            <Text style={s.link}>Sign in instead, or reset your password</Text>
          </Pressable>
        ) : null}
        <Pressable
          style={[s.btn, busy && s.btnDisabled]}
          onPress={() => void submit()}
          disabled={busy}
        >
          <Text style={s.btnText}>{busy ? "Creating…" : "Create account"}</Text>
        </Pressable>
        <GoogleLoginButton
          disabled={busy}
          setBusy={setBusy}
          setError={(message) => {
            setEmailTaken(false);
            setError(message);
          }}
          onSuccess={() => {
            if (router.canGoBack()) router.back();
            else router.replace("/");
          }}
        />
        <Link href={PRIVACY_POLICY_URL} style={s.link}>
          Privacy Policy
        </Link>
        <Pressable onPress={() => router.replace("/login")}>
          <Text style={s.link}>Already have an account? Sign in</Text>
        </Pressable>
      </View>
    </KeyboardAwareScrollView>
  );
}
