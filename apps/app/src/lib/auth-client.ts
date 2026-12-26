import { createAuthClient } from "better-auth/react";
import { adminClient, emailOTPClient } from "better-auth/client/plugins";
import { polarClient } from "@polar-sh/better-auth/client";
import { getPublicConfigKey } from "~/lib/public-config";

const plugins = [adminClient(), polarClient(), emailOTPClient()];

export const authClient = createAuthClient({
  plugins,
  baseURL:
    typeof window !== "undefined"
      ? window.location.origin
      : getPublicConfigKey("PUBLIC_BASE_URL"),
});

export const { signIn, signOut, signUp, useSession } = authClient;
