import { useBlocker, type ShouldBlockFn } from "@tanstack/react-router";
import { useCallback, useEffect } from "react";
import { isInParty } from "../../lib/party/engine-types";
import { usePartyEngine } from "../../lib/party/use-party";
import { toast } from "../../lib/toast";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";

/**
 * Asks before a navigation that would end the player's party. Home leaves the
 * party, and the join page is for entering another one. Other pages keep it
 * running, except that a game in progress stops when its view closes.
 */
export function PartyLeaveGuard() {
  const { state, engine } = usePartyEngine();
  // Reads the engine directly: after "Leave party", React may not have
  // rendered the new phase before the next navigation starts.
  const shouldBlockFn = useCallback<ShouldBlockFn>(
    ({ current, next }) => {
      const { phase } = engine.getState();
      if (!isInParty(phase)) return false;
      if (next.pathname === "/" || next.pathname === "/join") return true;
      const inGame = phase === "playing" || phase === "switching";
      return inGame && current.pathname === "/party" && next.pathname !== "/party";
    },
    [engine],
  );
  // Reloading rejoins the party, so it needs no prompt.
  const blocker = useBlocker({ shouldBlockFn, enableBeforeUnload: false, withResolver: true });

  // Kicked while deciding: stay, so the page can say what happened.
  const partyLost = state.phase !== "idle" && !isInParty(state.phase);
  useEffect(() => {
    if (partyLost) blocker.reset?.();
  }, [partyLost, blocker]);

  const leave = async () => {
    try {
      await engine.leaveParty();
      toast.success("You left the party.");
      blocker.proceed?.();
    } catch {
      toast.danger("Couldn't leave the party. Try again.");
    }
  };

  return (
    <Dialog
      open={blocker.status === "blocked"}
      onClose={() => blocker.reset?.()}
      title="Leave the party?"
      className="max-w-sm"
    >
      <div className="flex flex-col gap-4">
        <p>Going back or opening another page will take you out of this party.</p>
        <div className="button-row self-end">
          <Button variant="default" soft onClick={() => blocker.reset?.()}>
            Stay in party
          </Button>
          <Button variant="danger" onClick={() => void leave()}>
            Leave party
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
