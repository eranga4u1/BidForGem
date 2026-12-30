/**
 * API + socket base URLs. Overridable per build via EXPO_PUBLIC_* env vars
 * (inlined by Expo at build time); defaults to the hosted Render API so the app
 * works on a device out of the box.
 */
export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? "https://bidforgem.onrender.com";
export const SOCKET_URL = process.env.EXPO_PUBLIC_SOCKET_URL ?? API_URL;
const ANDROID_PACKAGE = "com.bidforgem.app";
export const PLAY_STORE_APP_URL = `market://details?id=${ANDROID_PACKAGE}`;
export const PLAY_STORE_WEB_URL = `https://play.google.com/store/apps/details?id=${ANDROID_PACKAGE}`;
export const PRIVACY_POLICY_URL = "https://bidforgem.com/privacy";
