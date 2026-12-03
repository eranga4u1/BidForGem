import type { GoogleChallengePurpose, GoogleCredential } from "@gem/contracts";
import Constants, { ExecutionEnvironment } from "expo-constants";
import { Platform } from "react-native";
import { api, GemApiError } from "./api";

const clientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim();
export const googleSignInEnabled =
  Platform.OS === "android" &&
  Constants.executionEnvironment !== ExecutionEnvironment.StoreClient &&
  Boolean(clientId);

let credentialRequestPending = false;

export async function getGoogleCredential(
  purpose: GoogleChallengePurpose,
): Promise<GoogleCredential | null> {
  if (!googleSignInEnabled || !clientId) throw new Error("Google Sign-In is unavailable.");
  if (credentialRequestPending) return null;

  credentialRequestPending = true;
  try {
    const { GoogleOneTapSignIn, isSuccessResponse, isCancelledResponse } =
      await import("react-native-nitro-google-signin");
    const nonce = await api.auth.googleChallenge(purpose);
    GoogleOneTapSignIn.configure({ webClientId: clientId, nonce });
    await GoogleOneTapSignIn.checkPlayServices(false);
    const response = await GoogleOneTapSignIn.presentExplicitSignIn();
    if (isCancelledResponse(response)) return null;
    if (!isSuccessResponse(response) || !response.data?.idToken) {
      throw new Error("Google did not return a credential.");
    }
    return { idToken: response.data.idToken };
  } finally {
    credentialRequestPending = false;
  }
}

export function googleAuthError(error: unknown): string {
  return error instanceof GemApiError
    ? error.message
    : "Couldn’t continue with Google. Please try again.";
}
