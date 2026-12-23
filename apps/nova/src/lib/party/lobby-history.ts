import { useRouter } from "@tanstack/react-router";
import { useCallback } from "react";

declare module "@tanstack/react-router" {
  interface HistoryState {
    /** How many entries back the lobby is, on pages opened from it. */
    lobbyDistance?: number;
  }
}

/** Go back to the lobby's own history entry, so browsing never piles up entries. */
export function useReturnToLobby(): () => void {
  const router = useRouter();
  return useCallback(() => {
    const { pathname, state } = router.state.location;
    if (state.lobbyDistance !== undefined) {
      router.history.go(-state.lobbyDistance);
      return;
    }
    // Opened by its URL: there is no lobby entry to go back to.
    void router.navigate({ to: "/party", search: {}, replace: pathname === "/party" });
  }, [router]);
}
