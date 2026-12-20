import type { GoogleCredential, LinkGoogleInput, PublicUser } from "@gem/contracts";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api, GemApiError } from "./api";

type Status = "loading" | "authenticated" | "anonymous";

interface AuthContextValue {
  user: PublicUser | null;
  status: Status;
  login: (email: string, password: string) => Promise<void>;
  loginWithGoogle: (credential: GoogleCredential) => Promise<void>;
  linkGoogle: (input: LinkGoogleInput) => Promise<void>;
  register: (name: string, email: string, password: string, phone?: string) => Promise<void>;
  logout: () => Promise<void>;
  deleteAccount: (proof: string | GoogleCredential) => Promise<void>;
  refreshEmailVerification: () => Promise<void>;
  /** Save name + contact numbers ("" clears a number). */
  updateProfile: (input: { name: string; phone: string; phone2: string }) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }): React.ReactElement {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [status, setStatus] = useState<Status>("loading");

  useEffect(() => {
    let active = true;
    void (async () => {
      // The client refreshes off the stored refresh token when needed; a
      // missing/expired session throws UnauthenticatedError → anonymous.
      try {
        const me = await api.auth.me();
        if (active) {
          setUser(me);
          setStatus("authenticated");
        }
      } catch {
        if (active) setStatus("anonymous");
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async (email: string, password: string): Promise<void> => {
    const { user: u } = await api.auth.login({ email, password });
    setUser(u);
    setStatus("authenticated");
  }, []);

  const loginWithGoogle = useCallback(async (credential: GoogleCredential): Promise<void> => {
    const { user: account } = await api.auth.loginWithGoogle(credential);
    setUser(account);
    setStatus("authenticated");
  }, []);

  const linkGoogle = useCallback(async (input: LinkGoogleInput): Promise<void> => {
    setUser(await api.auth.linkGoogle(input));
  }, []);

  const register = useCallback(
    async (name: string, email: string, password: string, phone?: string): Promise<void> => {
      const { user: u } = await api.auth.register({ name, email, password, phone: phone ?? null });
      setUser(u);
      setStatus("authenticated");
    },
    [],
  );

  const logout = useCallback(async (): Promise<void> => {
    await api.auth.logout();
    setUser(null);
    setStatus("anonymous");
  }, []);

  const deleteAccount = useCallback(async (proof: string | GoogleCredential): Promise<void> => {
    await api.auth.deleteAccount(proof);
    setUser(null);
    setStatus("anonymous");
  }, []);

  const updateProfile = useCallback(
    async (input: { name: string; phone: string; phone2: string }): Promise<void> => {
      const u = await api.auth.updateMe({
        name: input.name,
        phone: input.phone || null,
        phone2: input.phone2 || null,
      });
      setUser(u);
    },
    [],
  );

  const refreshEmailVerification = useCallback(async (): Promise<void> => {
    const account = await api.auth.me();
    setUser((current) =>
      current?.id === account.id && account.emailVerified && !current.emailVerified
        ? { ...current, emailVerified: true }
        : current,
    );
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      status,
      login,
      loginWithGoogle,
      linkGoogle,
      register,
      logout,
      deleteAccount,
      updateProfile,
      refreshEmailVerification,
    }),
    [
      user,
      status,
      login,
      loginWithGoogle,
      linkGoogle,
      register,
      logout,
      deleteAccount,
      updateProfile,
      refreshEmailVerification,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within an AuthProvider");
  return ctx;
}

export { GemApiError };
