import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ExternalGameFrame } from "./ExternalGameFrame";

const ROOM = { url: "https://www.qwiqwit.com/autojoin/1" };

function frameSrc(): string {
  return (screen.getByTitle("QwiqWit") as HTMLIFrameElement).getAttribute("src") ?? "";
}

describe("ExternalGameFrame", () => {
  it("joins with the player's name and the room creator's host flag", () => {
    render(
      <ExternalGameFrame gameId="qwiqwit" title="QwiqWit" room={ROOM} displayName="Ada" isHost />,
    );
    expect(frameSrc()).toBe(
      "https://www.qwiqwit.com/autojoin/1?rocketcrab=true&name=Ada&ishost=true",
    );
  });

  it("keeps the frame URL when the player renames mid-game", () => {
    const { rerender } = render(
      <ExternalGameFrame
        gameId="qwiqwit"
        title="QwiqWit"
        room={ROOM}
        displayName="Ada"
        isHost={false}
      />,
    );
    const before = frameSrc();
    rerender(
      <ExternalGameFrame
        gameId="qwiqwit"
        title="QwiqWit"
        room={ROOM}
        displayName="Ada Lovelace"
        isHost={false}
      />,
    );
    expect(frameSrc()).toBe(before);
  });

  it("shows a message instead of a frame for a room off the game's site", () => {
    render(
      <ExternalGameFrame
        gameId="qwiqwit"
        title="QwiqWit"
        room={{ url: "https://evil.example/" }}
        displayName="Ada"
        isHost={false}
      />,
    );
    expect(screen.queryByTitle("QwiqWit")).not.toBeInTheDocument();
    expect(screen.getByText("QwiqWit's room points outside the game's site.")).toBeInTheDocument();
  });
});
