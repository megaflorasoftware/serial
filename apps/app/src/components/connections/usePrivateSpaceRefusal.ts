import { create } from "zustand";

/**
 * The PDS returned from a permission request without the private space, so it
 * has none, whatever the earlier check said. Kept for the page's lifetime so
 * the pane stops offering it.
 */
export const usePrivateSpaceRefusal = create(() => ({ refused: false }));

export function recordPrivateSpaceRefusal() {
  usePrivateSpaceRefusal.setState({ refused: true });
}
