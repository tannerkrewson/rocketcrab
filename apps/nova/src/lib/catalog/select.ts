import { PROTOCOL_VERSION } from "@rocketcrab/protocol";
import type { PartyEngine, PartyGameSelection } from "../party/engine";
import { fetchHostedNovaSource } from "./hosted";
import type { CatalogGame, NovaCatalogGame } from "./types";

/** The party source for a hosted Nova game: its listing plus its fetched HTML. */
async function hostedNovaSourceSpec(game: NovaCatalogGame) {
  return {
    gameId: game.id,
    title: game.name,
    source: await fetchHostedNovaSource(game),
    apiVersion: PROTOCOL_VERSION,
  };
}

/**
 * What the engine needs to play a listed game. The engine creates external
 * games' rooms; hosted Nova games are fetched here and then shared exactly
 * like a saved game.
 */
export async function catalogGameSelection(game: CatalogGame): Promise<PartyGameSelection> {
  return game.play.kind === "external"
    ? { kind: "external", gameId: game.id }
    : hostedNovaSourceSpec(game as NovaCatalogGame);
}

/** Pick a listed game for the party (host only). */
export async function selectCatalogGame(
  engine: Pick<PartyEngine, "selectGame">,
  game: CatalogGame,
): Promise<void> {
  await engine.selectGame(await catalogGameSelection(game));
}
