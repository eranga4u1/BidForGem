import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { getGoogleCredential, googleAuthError, googleSignInEnabled } from "@/lib/google-auth";

type NativeButton = typeof import("react-native-nitro-google-signin").GoogleSignInButton;

export function GoogleLoginButton({
  disabled,
  setBusy,
  setError,
  onSuccess,
}: {
  disabled: boolean;
  setBusy: (busy: boolean) => void;
  setError: (error: string | null) => void;
  onSuccess: () => void;
}): React.ReactElement | null {
  const { loginWithGoogle } = useAuth();
  const [Button, setButton] = useState<NativeButton>();

  useEffect(() => {
    if (!googleSignInEnabled) return;
    let active = true;
    void import("react-native-nitro-google-signin")
      .then(({ GoogleSignInButton }) => {
        if (active) setButton(() => GoogleSignInButton);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  if (!Button) return null;

  async function onPress(): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      const credential = await getGoogleCredential("sign_in");
      if (!credential) return;
      await loginWithGoogle(credential);
      onSuccess();
    } catch (error) {
      setError(googleAuthError(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button
      accessibilityLabel="Continue with Google"
      colorScheme="light"
      size="standard"
      signInBehavior="none"
      disabled={disabled}
      onPress={onPress}
      style={{ alignSelf: "center", marginTop: 12 }}
    />
  );
}
