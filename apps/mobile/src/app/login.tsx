import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { GoogleLoginButton } from "@/components/GoogleLoginButton";
import { GemApiError, useAuth } from "@/lib/auth";
import { authStyles as s } from "@/lib/auth-styles";
import { theme } from "@/lib/theme";

export default function LoginScreen(): React.ReactElement {
  const router = useRouter();
  const { login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(): Promise<void> {
    setError(null);
    setBusy(true);
    try {
      await login(email.trim(), password);
      router.back();
    } catch (err) {
      setError(
        err instanceof GemApiError && err.code === "INVALID_CREDENTIALS"
          ? "Incorrect email or password."
          : err instanceof GemApiError && err.code === "RATE_LIMITED"
            ? "Too many sign-in attempts. Please wait 15 minutes and try again."
            : "Couldn’t sign in. Please try again.",
      );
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
        <Text style={s.title}>Welcome back</Text>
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
        <Text style={s.label}>Password</Text>
        <TextInput
          style={s.input}
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          placeholder="••••••••"
          placeholderTextColor={theme.faint}
        />
        {error && <Text style={s.error}>{error}</Text>}
        <Pressable
          style={[s.btn, busy && s.btnDisabled]}
          onPress={() => void submit()}
          disabled={busy}
        >
          <Text style={s.btnText}>{busy ? "Signing in…" : "Sign in"}</Text>
        </Pressable>
        <GoogleLoginButton
          disabled={busy}
          setBusy={setBusy}
          setError={setError}
          onSuccess={() => {
            if (router.canGoBack()) router.back();
            else router.replace("/");
          }}
        />
        <Pressable onPress={() => router.push("/forgot-password")}>
          <Text style={s.link}>Forgot password?</Text>
        </Pressable>
        <Pressable onPress={() => router.replace("/register")}>
          <Text style={s.link}>No account? Create one</Text>
        </Pressable>
      </View>
    </KeyboardAwareScrollView>
  );
}
