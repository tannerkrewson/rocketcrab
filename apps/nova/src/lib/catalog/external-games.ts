import type { ExternalCatalogGame } from "./types.ts";
import { relayRequest, type RelayEndpointKey } from "./relay.ts";
import { joinRoomUrl, postJson, randomRoomId, rocketcrabUrl, roomField } from "./join-url.ts";

/**
 * External games: each runs on its own server. Room creation runs in the
 * browser, or through the scoped edge relay when the upstream sends no CORS
 * headers. frameOrigins supplies the strict main-origin CSP allowlist
 * (apps/nova/vite.config.ts).
 */

function origins(displayUrlHref: string, ...extra: string[]): string[] {
  return [...new Set([new URL(displayUrlHref).origin, ...extra])];
}

/** Room creation through the relay for a game that answers with a short room code. */
async function relayRoomCode(
  site: string,
  endpoint: RelayEndpointKey,
  { game, field = "code" }: { game?: string; field?: string } = {},
): Promise<string> {
  const reply = await relayRequest<Record<string, unknown>>(
    endpoint,
    game === undefined ? {} : { body: { game } },
  );
  const code = reply[field];
  if (typeof code !== "string" || code === "") {
    throw new Error(`${site} didn't return a room code.`);
  }
  return code;
}

const fishbowl: ExternalCatalogGame = {
  id: "fishbowl",
  name: "Fishbowl",
  author: "Avi Moondra",
  description:
    "Fishbowl is a virtual version of a fun (and mostly hilarious) guessing game, designed for any group of all ages! You'll need at least 4 to play, but it only gets more fun with more players. Hop on a video call, and play through rounds of Taboo, Charades, and Password.",
  displayUrlHref: "https://fishbowl-game.com/",
  donationUrlText: "Buy Avi a coffee!",
  donationUrlHref: "https://www.buymeacoffee.com/fishbowlgame",
  guideUrl: "https://fishbowl-game.com/",
  pictures: [
    "https://i.imgur.com/bWlUX5R.jpg",
    "https://i.imgur.com/YkEzh3q.jpg",
    "https://i.imgur.com/Kj5ZZyV.jpg",
    "https://i.imgur.com/NZB2fGn.jpg",
    "https://i.imgur.com/EgXpK11.jpg",
    "https://i.imgur.com/eY5NF46.jpg",
    "https://i.imgur.com/OtRqoy5.jpg",
    "https://i.imgur.com/DPCalID.jpg",
  ],
  difficulty: "easy",
  genres: [],
  players: "4+",
  play: {
    kind: "external",
    frameOrigins: origins("https://fishbowl-game.com/"),
    connectOrigins: ["https://fishbowl-graphql.onrender.com"],
    createRoom: async () => {
      const newGameUrl = "https://fishbowl-graphql.onrender.com/v1/graphql";
      const {
        data: {
          newGame: { join_code: joinCode },
        },
      } = await postJson<{
        data: { newGame: { join_code: string } };
      }>(newGameUrl, {
        query: "mutation  {\n  newGame {\n    join_code\n  }\n}\n",
        variables: null,
      });
      return { url: `https://fishbowl-game.com/game/${joinCode}/lobby` };
    },
    // Fishbowl reads `hideshare` where other games read `rocketcrab`.
    joinUrl: (room, player) =>
      rocketcrabUrl(roomField(room, "url"), player, { rename: { rocketcrab: "hideshare" } }),
  },
};

const justone: ExternalCatalogGame = {
  id: "justone",
  name: "Just One",
  author: "CJ Quines",
  basedOn: {
    game: "Just One",
    author: "Ludovic Roudy & Bruno Sautter",
    link: "https://www.rprod.com/en/games/just-one/",
    bggId: 254640,
  },
  description: `Just One is a cooperative party game in which you play
        together to discover as many mystery words as possible. Find the best
        clue to help your teammate. Be unique, as all identical clues will be
        cancelled! Everyone writes one-word clues to help a guesser guess their
        mystery word. The catch: you can't show the guesser clues that two or
        more people write.

        Enter your name when the game asks for it. If you cancel, you can only
        watch.`,
  displayUrlHref: "https://just1.herokuapp.com/",
  difficulty: "easy",
  genres: [],
  players: "3+",
  pictures: [
    "https://i.imgur.com/KX3Sjsi.jpg",
    "https://i.imgur.com/dDu2mMg.jpg",
    "https://i.imgur.com/tZWRVvu.jpg",
    "https://i.imgur.com/hMeiX8k.jpg",
    "https://i.imgur.com/plGWABz.jpg",
  ],
  play: {
    kind: "external",
    frameOrigins: origins("https://just1.herokuapp.com/"),
    createRoom: async () => ({
      url: `https://just1.herokuapp.com/room/rocketcrab-${randomRoomId()}`,
    }),
    joinUrl: joinRoomUrl,
  },
};

const longwave: ExternalCatalogGame = {
  id: "longwave",
  name: "Longwave",
  author: "Evan Bailey & Margarethe Schoen",
  basedOn: {
    game: "Wavelength",
    author: "Wolfgang Warsch, Alex Hague, & Justin Vickers",
    link: "https://www.wavelength.zone/",
    bggId: 262543,
  },
  description:
    "Wavelength is a social guessing game where two teams compete to read each other's minds. It's a thrilling experience of TALKING and THINKING and HIGH FIVING that anyone can play—but it also has some of that deep word game sorcery, like Codenames, where your decisions feel tense, strategic, meaningful.",
  displayUrlHref: "https://longwave.web.app/",
  difficulty: "easy",
  genres: [],
  players: "2-12+",
  guideUrl: "https://www.ultraboardgames.com/wavelength/game-rules.php",
  pictures: [
    "https://i.imgur.com/yDx8aln.jpg",
    "https://i.imgur.com/JrjlylN.jpg",
    "https://i.imgur.com/57LlwWA.jpg",
    "https://i.imgur.com/cuGMgKv.jpg",
    "https://i.imgur.com/u36UW03.jpg",
  ],
  play: {
    kind: "external",
    frameOrigins: origins("https://longwave.web.app/"),
    createRoom: async () => ({ url: `https://longwave.web.app/rocketcrab-${randomRoomId()}` }),
    joinUrl: joinRoomUrl,
  },
};

/** Room creation redirects to the new room; use the final response URL. */
function netgamesioGame(
  urlId: string,
  {
    name,
    description,
    basedOn,
    difficulty,
    genres,
    players,
    guideUrl,
    pictures,
  }: Pick<
    ExternalCatalogGame,
    | "name"
    | "description"
    | "basedOn"
    | "difficulty"
    | "genres"
    | "players"
    | "guideUrl"
    | "pictures"
  >,
): ExternalCatalogGame {
  return {
    id: `netgamesio-${urlId}`,
    name,
    author: "Luke Tsekouras",
    basedOn,
    description,
    displayUrlHref: "https://netgames.io/",
    donationUrlText: "Buy Luke a coffee!",
    donationUrlHref: "https://www.buymeacoffee.com/lukegt",
    difficulty,
    genres,
    players,
    ...(guideUrl ? { guideUrl } : {}),
    ...(pictures ? { pictures } : {}),
    play: {
      kind: "external",
      frameOrigins: origins("https://netgames.io/"),
      // The redirect has no CORS headers; the scoped relay follows it server-side.
      createRoom: async () => {
        const { url } = await relayRequest<{ url: string }>("netgamesio-new", { urlId });
        if (typeof url !== "string") {
          throw new Error("netgames.io couldn't create a room.");
        }
        return { url };
      },
      joinUrl: joinRoomUrl,
    },
  };
}

const netgamesioGames: ExternalCatalogGame[] = [
  netgamesioGame("avalon", {
    name: "Avalon",
    description:
      "The Loyal Servants of Arthur are on a quest for the Holy Grail. However, the evil Minions of Mordred are amidst the good, and they wish to destroy their prize. They are well hidden, and are colluding in secret. Merlin knows where the Evil ones lie, but cannot reveal his knowledge for he will die if they learn his identity. Can the quest succeed despite the treachery afoot?",
    basedOn: {
      game: "The Resistance: Avalon",
      author: "Don Eskridge",
      link: "https://indieboardsandcards.com/index.php/our-games/the-resistance-avalon/",
      bggId: 128882,
    },
    difficulty: "medium",
    genres: [],
    players: "5-10",
    guideUrl: "https://www.ultraboardgames.com/avalon/game-rules.php",
    pictures: [
      "https://i.imgur.com/v8oxIRT.jpg",
      "https://i.imgur.com/WUMpkhM.jpg",
      "https://i.imgur.com/7uOSax6.jpg",
      "https://i.imgur.com/BobyYTI.jpg",
      "https://i.imgur.com/OPmUuiK.jpg",
      "https://i.imgur.com/ROlMAgt.jpg",
    ],
  }),
  netgamesioGame("love-letter", {
    name: "Love Letter",
    description:
      "Love Letter is a game of risk, deduction, and luck for 2–4 players. Your goal is to get your love letter into Princess Annette's hands while deflecting the letters from competing suitors. From a deck with only sixteen cards, each player starts with only one card in hand; one card is removed from play. On a turn, you draw one card, and play one card, trying to expose others and knock them from the game. Powerful cards lead to early gains, but make you a target. Rely on weaker cards for too long, however, and your letter may be tossed in the fire!",
    basedOn: {
      game: "Love Letter",
      author: "Seiji Kanai",
      link: "https://www.zmangames.com/en/games/love-letter/",
      bggId: 129622,
    },
    difficulty: "medium",
    genres: [],
    players: "2-4",
    guideUrl: "https://www.ultraboardgames.com/love-letter/game-rules.php",
    pictures: [
      "https://i.imgur.com/AST27jv.jpg",
      "https://i.imgur.com/h1eLGMu.jpg",
      "https://i.imgur.com/s64xb9b.jpg",
      "https://i.imgur.com/h5KTTlm.jpg",
      "https://i.imgur.com/kTquWLO.jpg",
    ],
  }),
  netgamesioGame("secret-sith", {
    name: "Secret Sith",
    description:
      "Secret Hitler with a Star Wars theme. The Loyalists and Separatists fight for political power in the Galactic Republic, and each side wants to enact its own policies. The Separatists are outnumbered but know each other, and one of them is the secret Sith. If the Sith is elected Chancellor once enough Separatist policies are in effect, the Separatists win on the spot. The host can switch to the original Secret Hitler theme when the game starts.",
    basedOn: {
      game: "Secret Hitler",
      author: "Goat, Wolf, & Cabbage LLC",
      link: "https://www.secrethitler.com/",
      bggId: 188834,
    },
    difficulty: "hard",
    genres: [],
    players: "5-10",
    guideUrl: "https://www.ultraboardgames.com/secret-hitler/game-rules.php",
    pictures: ["https://i.imgur.com/T35jSu8.jpg", "https://i.imgur.com/KKlKmM1.jpg"],
  }),
  netgamesioGame("codewords", {
    name: "Codewords",
    description:
      "Rival Codebreakers race to identify which of the 25 Codewords are their own. They do this by listening to their Codemasters, who take turns giving one-word clues. The Codebreakers try to guess which words their Codemaster meant, one at a time. If they guess correctly, they may continue guessing until they either run out of ideas for the given clue or get a Codeword wrong. Then it is the other team's turn to give a clue and guess. The first team to reveal all their Codewords wins the game, but don't touch the Corrupted Codeword!",
    basedOn: {
      game: "Codenames",
      author: "Vlaada Chvátil",
      link: "https://codenamesgame.com/",
      bggId: 178900,
    },
    difficulty: "medium",
    genres: [],
    players: "4+",
    guideUrl: "https://www.ultraboardgames.com/codenames/game-rules.php",
    pictures: [
      "https://i.imgur.com/fnrZNkH.jpg",
      "https://i.imgur.com/MaGgXl2.jpg",
      "https://i.imgur.com/LeCRShS.jpg",
      "https://i.imgur.com/lX86Ckk.jpg",
      "https://i.imgur.com/g1aUMBw.jpg",
      "https://i.imgur.com/acBoU7U.jpg",
      "https://i.imgur.com/tgTSLbV.jpg",
    ],
  }),
  netgamesioGame("onu-werewolf", {
    name: "One Night Ultimate Werewolf",
    description:
      "Each player takes on the role of a Villager, a Werewolf, or a special character. It's your job to figure out who the Werewolves are and to kill at least one of them in order to win... unless you've become a Werewolf yourself.",
    basedOn: {
      game: "One Night Ultimate Werewolf",
      author: "Bezier Games",
      link: "https://beziergames.com/collections/all-uw-titles/products/one-night-ultimate-werewolf",
      bggId: 147949,
    },
    difficulty: "medium",
    genres: [],
    players: "3-18",
    guideUrl: "https://www.ultraboardgames.com/one-night-ultimate-werewolf/game-rules.php",
    pictures: [
      "https://i.imgur.com/zkl4wHv.jpg",
      "https://i.imgur.com/wljtGCg.jpg",
      "https://i.imgur.com/sRx8zxd.jpg",
      "https://i.imgur.com/keMR7dH.jpg",
      "https://i.imgur.com/vBDeKsc.jpg",
      "https://i.imgur.com/NBOFU6r.jpg",
      "https://i.imgur.com/p9ZxEhH.jpg",
    ],
  }),
  netgamesioGame("enigma", {
    name: "Enigma",
    description:
      'Two warring factions are trying to send secret messages to their comrades, but their communications are broadcast for the enemy to see. To keep their messages secret, each faction "encrypts" their messages using 4 keywords, known only to their comrades. Meanwhile, the enemy tries to intercept their messages by listening to their clues and figuring out the enemy\'s keywords. The first faction to intercept 2 messages from the other faction wins, unless a faction loses by miscommunicating 2 of their own messages.',
    basedOn: {
      game: "Decrypto",
      author: "Thomas Dagenais-Lespérance",
      link: "https://www.scorpionmasque.com/en/decrypto",
      bggId: 225694,
    },
    difficulty: "hard",
    genres: [],
    players: "4+",
    guideUrl: "https://www.ultraboardgames.com/decrypto/game-rules.php",
    pictures: [
      "https://i.imgur.com/QYstRgP.jpg",
      "https://i.imgur.com/YgLUFYb.jpg",
      "https://i.imgur.com/CoIo6yI.jpg",
      "https://i.imgur.com/416bKnE.jpg",
      "https://i.imgur.com/UjfApw6.jpg",
    ],
  }),
];

/** Create one outofcontext.party room per game; all players share its lobby URL. */
function outOfContextGame(
  game: string,
  {
    name,
    description,
    basedOn,
    difficulty,
    genres,
    players,
    minPlayers,
    pictures,
  }: Pick<
    ExternalCatalogGame,
    | "name"
    | "description"
    | "basedOn"
    | "difficulty"
    | "genres"
    | "players"
    | "minPlayers"
    | "pictures"
  >,
): ExternalCatalogGame {
  const origin = "https://outofcontext.party";
  return {
    id: `ooc-${game}`,
    name,
    author: "Isaac Hirschfeld",
    basedOn,
    description,
    displayUrlHref: origin + "/",
    minPlayers,
    maxPlayers: 255,
    difficulty,
    genres,
    players,
    ...(pictures ? { pictures } : {}),
    play: {
      kind: "external",
      frameOrigins: origins(origin + "/"),
      // The upstream returns no CORS headers, so use the scoped relay.
      createRoom: async () => ({
        url: `${origin}/lobby/${await relayRoomCode("outofcontext.party", "ooc-rocketcrab", { game })}`,
      }),
      joinUrl: joinRoomUrl,
    },
  };
}

const outOfContextGames: ExternalCatalogGame[] = [
  outOfContextGame("story", {
    name: "Raconteur",
    description: `Collaborate in writing stories one line at a time with
            minimal context.

            Raconteur is inspired by improv-type games where players
            contribute to a story one sentence or one word at a time.
            The idea is to create unique stories from a train of thought
            going who knows where. Continuity is held only by the last line
            in the story, so writing with ambiguity allows for more
            interesting stories.`,
    basedOn: {
      game: "Consequences, FoldingStory",
      link: "https://en.wikipedia.org/wiki/Consequences_(game)",
    },
    difficulty: "easy",
    genres: ["writing"],
    minPlayers: 2,
    players: "2+",
    pictures: [
      "https://i.imgur.com/d3qNPi4.jpg",
      "https://i.imgur.com/yd8klf4.jpg",
      "https://i.imgur.com/gyCBqMh.jpg",
    ],
  }),
  outOfContextGame("redacted", {
    name: "Redacted",
    description: `Collaborate in writing, tampering, and repairing
            stories one line at a time.

            Redacted is an extension upon Raconteur. Players still
            contribute to a story, however now players are able to interact
            with the lines other players have written. This game is meant to
            be played after a familiarity with no context line-by-line
            stories is established.`,
    basedOn: null,
    difficulty: "medium",
    genres: ["writing"],
    minPlayers: 4,
    players: "4+",
    pictures: [
      "https://i.imgur.com/n4QYeLp.jpg",
      "https://i.imgur.com/IQ6DAhF.jpg",
      "https://i.imgur.com/urUahk6.jpg",
      "https://i.imgur.com/QSX70Nv.jpg",
      "https://i.imgur.com/vaIJQwM.jpg",
    ],
  }),
  outOfContextGame("recipe", {
    name: "Hodgepodge",
    description: `Collaborate in splicing together recipes for anything.

            Hodgepodge is fairly complicated in the sense that there is not a
            single streamlined direction for each instruction set. Players
            submit steps in a recipe following a theme, ingredients without
            any context, and potential hazards without context. This mixture
            of randomness and context tends to be awfully delicious.`,
    basedOn: null,
    difficulty: "medium",
    genres: ["writing"],
    minPlayers: 2,
    players: "2+",
    pictures: [
      "https://i.imgur.com/IAC751C.jpg",
      "https://i.imgur.com/BvdwE7v.jpg",
      "https://i.imgur.com/Mezk17h.jpg",
      "https://i.imgur.com/lkD8Xbf.jpg",
      "https://i.imgur.com/a8jCj5t.jpg",
    ],
  }),
];

const qwiqwit: ExternalCatalogGame = {
  id: "qwiqwit",
  name: "QwiqWit",
  author: "Paul Wind & TypesInCode",
  description:
    "In QwiqWit, there's no right or wrong answers. Just enter what you think is funny. Your answers will go head-to-head against other players. The rest of the players in the room will vote on their favorite answer. Be sure to vote! It could be worth extra points (eventually).",
  displayUrlHref: "https://www.qwiqwit.com/",
  donationUrlText: "Buy the developers a coffee!",
  donationUrlHref: "https://www.buymeacoffee.com/qwiqwit",
  difficulty: "easy",
  genres: [],
  minPlayers: 3,
  maxPlayers: 30,
  pictures: [
    "https://i.imgur.com/5mX4zf7.jpg",
    "https://i.imgur.com/cPZFcYr.jpg",
    "https://i.imgur.com/690VrZJ.jpg",
    "https://i.imgur.com/X4BZKmA.jpg",
  ],
  play: {
    kind: "external",
    frameOrigins: origins("https://www.qwiqwit.com/"),
    createRoom: async () => ({ url: `https://www.qwiqwit.com/autojoin/${randomRoomId()}` }),
    joinUrl: joinRoomUrl,
  },
};

const beanbag: ExternalCatalogGame = {
  id: "beanbag",
  name: "Beanbag",
  author: "Joinity",
  description: `A bag of quick party games to play in one room. Make up believable lies
        and spot the real fact in Fakeypedia, find out how well you know each
        other in Hive Mind, think like everyone else in Main Stream, and more.
        The host picks which one to play.`,
  displayUrlHref: "https://beanbag.joinity.site/",
  difficulty: "easy",
  genres: ["drawing", "writing", "trivia"],
  players: "3-12",
  minPlayers: 2,
  maxPlayers: 12,
  play: {
    kind: "external",
    frameOrigins: origins("https://beanbag.joinity.site/"),
    connectOrigins: ["https://bbserver.joinity.site"],
    emptyRoomsExpire: true,
    createRoom: async () => {
      const { roomId } = await postJson<{ roomId?: string }>(
        "https://bbserver.joinity.site/matchmake/create/beanbag",
        {
          name: "Rocketcrab",
          avatar: JSON.stringify({ id: "4" }),
          playerId: `p_${randomRoomId()}`,
          lobbyLanguage: "en",
        },
      );
      // "LONDON-Z3AD": players join by the word before the dash.
      const code = roomId?.split("-")[0];
      if (!code) throw new Error("Beanbag didn't return a room code.");
      return { code };
    },
    joinUrl: (room, player) =>
      rocketcrabUrl("https://beanbag.joinity.site/", player, {
        params: { room: roomField(room, "code") },
      }),
  },
};

const doodleguesser: ExternalCatalogGame = {
  id: "doodleguesser",
  name: "DoodleGuesser",
  author: "DoodleGuesser",
  basedOn: { game: "Pictionary", author: "Robert Angel", bggId: 2281 },
  description:
    "One player picks a word and draws it while everyone else races to type the right guess. Take turns drawing until the last round.",
  displayUrlHref: "https://doodleguesser.com/",
  difficulty: "easy",
  genres: ["drawing"],
  minPlayers: 2,
  maxPlayers: 8,
  play: {
    kind: "external",
    frameOrigins: origins("https://doodleguesser.com/"),
    createRoom: async () => ({
      url: `https://doodleguesser.com/room/${await relayRoomCode("DoodleGuesser", "doodleguesser-room")}`,
    }),
    joinUrl: joinRoomUrl,
  },
};

const letterderby: ExternalCatalogGame = {
  id: "letterderby",
  name: "LetterDerby",
  author: "LetterDerby",
  basedOn: {
    game: "Wordle",
    author: "Josh Wardle",
    link: "https://www.nytimes.com/games/wordle/index.html",
  },
  description:
    "Race your friends to the secret word. Everyone gets the same word and guesses at the same time, and you can watch each other's boards fill up. The host can change the word length, difficulty and number of rounds.",
  displayUrlHref: "https://letterderby.com/",
  difficulty: "easy",
  genres: [],
  minPlayers: 2,
  maxPlayers: 12,
  play: {
    kind: "external",
    frameOrigins: origins("https://letterderby.com/"),
    createRoom: async () => ({
      url: `https://letterderby.com/room/${await relayRoomCode("LetterDerby", "letterderby-room")}`,
    }),
    joinUrl: joinRoomUrl,
  },
};

function jklmGame(
  game: string,
  listing: Pick<ExternalCatalogGame, "name" | "description" | "genres">,
): ExternalCatalogGame {
  return {
    id: `jklm-${game}`,
    author: "Elisée Maurer",
    displayUrlHref: "https://jklm.fun/",
    difficulty: "easy",
    players: "2+",
    minPlayers: 2,
    ...listing,
    play: {
      kind: "external",
      frameOrigins: origins("https://jklm.fun/"),
      emptyRoomsExpire: true,
      createRoom: async () => ({
        url: `https://jklm.fun/${await relayRoomCode("JKLM.fun", "jklm-room", { game, field: "roomCode" })}`,
      }),
      joinUrl: joinRoomUrl,
    },
  };
}

const jklmGames: ExternalCatalogGame[] = [
  jklmGame("bombparty", {
    name: "BombParty",
    description:
      "A bomb goes around the circle. On your turn, type a word that contains the letters shown before it explodes. Run out of time and you lose a life. The last player standing wins.",
    genres: [],
  }),
  jklmGame("popsauce", {
    name: "PopSauce",
    description:
      "A fast pop culture quiz. Look at the picture or quote and type who or what it is before time runs out. The first player to 100 points wins.",
    genres: ["trivia"],
  }),
];

const songless: ExternalCatalogGame = {
  id: "songless",
  name: "Songless Party",
  author: "Songless",
  description: `Everyone hears the same second of a popular song, and the first to name
        it scores. If nobody gets it, the clip gets longer and is worth fewer
        points. Turn your sound on.`,
  displayUrlHref: "https://songless.info/party",
  difficulty: "easy",
  genres: ["trivia"],
  minPlayers: 2,
  maxPlayers: 8,
  play: {
    kind: "external",
    frameOrigins: origins("https://songless.info/"),
    createRoom: async () => ({
      url: `https://songless.info/party/${await relayRoomCode("Songless Party", "songless-room")}`,
    }),
    joinUrl: joinRoomUrl,
  },
};

const curvytron: ExternalCatalogGame = {
  id: "curvytron",
  name: "Curvytron 2",
  author: "Tom32i",
  basedOn: { game: "Achtung, die Kurve!" },
  description:
    "Steer a line that never stops growing, and don't hit a wall or anyone's trail. The last one alive wins the round. On a phone, turn it sideways and tap the left or right side to steer.",
  displayUrlHref: "https://curvytron2.com/",
  difficulty: "easy",
  genres: [],
  players: "2-10",
  minPlayers: 2,
  play: {
    kind: "external",
    frameOrigins: origins("https://curvytron2.com/"),
    // One region for everyone, since rooms aren't shared between regions. The
    // password keeps the room out of the site's public lobby list.
    createRoom: async () => ({
      url: `https://curvytron2.com/us-east/rocketcrab-${randomRoomId()}`,
      password: randomRoomId(),
    }),
    joinUrl: (room, player) =>
      rocketcrabUrl(roomField(room, "url"), player, {
        params: { password: roomField(room, "password") },
      }),
  },
};

/** The first player to open a made-up room name hosts it. */
function buddyBoardGame(
  path: string,
  listing: Pick<
    ExternalCatalogGame,
    "name" | "basedOn" | "description" | "difficulty" | "minPlayers" | "maxPlayers"
  >,
): ExternalCatalogGame {
  // Its invite links carry UTF-8 text as base64.
  const encode = (text: string) => btoa(String.fromCodePoint(...new TextEncoder().encode(text)));
  return {
    id: `buddyboardgames-${path}`,
    author: "BuddyBoardGames",
    displayUrlHref: "https://buddyboardgames.com/",
    genres: [],
    ...listing,
    play: {
      kind: "external",
      frameOrigins: origins("https://buddyboardgames.com/"),
      createRoom: async () => ({ code: `rc-${randomRoomId()}` }),
      joinUrl: (room, player) =>
        rocketcrabUrl(`https://buddyboardgames.com/${path}`, player, {
          params: {
            room: encode(roomField(room, "code")),
            // It refuses names with emoji or other punctuation.
            name: encode(player.name.replace(/[^\p{L}\p{M}\p{N} -]/gu, "").trim()),
          },
        }),
    },
  };
}

const buddyBoardGames: ExternalCatalogGame[] = [
  buddyBoardGame("uno", {
    name: "Uno",
    basedOn: { game: "Uno", author: "Merle Robbins", bggId: 2223 },
    description:
      "Match the color or number on the pile, hit your friends with draw fours, and get rid of all your cards first. Don't forget to call Uno when you're down to one card.",
    difficulty: "easy",
    minPlayers: 2,
    maxPlayers: 14,
  }),
  buddyBoardGame("yahtzee", {
    name: "Yahtzee",
    basedOn: { game: "Yahtzee", author: "Edwin S. Lowe", bggId: 2243 },
    description:
      "Roll five dice up to three times a turn, keep the ones you like, and fill your score sheet with straights, full houses and five of a kind. The highest total wins.",
    difficulty: "medium",
    minPlayers: 1,
    maxPlayers: 8,
  }),
  buddyBoardGame("poker", {
    name: "Poker",
    description:
      "Texas hold 'em with play chips. Bet, call or fold, bluff your friends, and take the pot with the best hand.",
    difficulty: "hard",
    minPlayers: 2,
    maxPlayers: 6,
  }),
];

const marioKart64: ExternalCatalogGame = {
  id: "mario-kart-64",
  name: "Mario Kart 64",
  author: "Oliver Sauter",
  description: `Race your friends in the browser, with touch controls on phones and
        computer players filling the empty spots. The first player in the room
        picks the tracks, and the next race starts on a timer.

        It's a big download the first time, so use Wi-Fi if you can.`,
  notice:
    "This is an unofficial fan project made and run by olivers.tools. Rocketcrab doesn't host, own or control the game or its files. It isn't affiliated with or endorsed by Nintendo or rocketcrab. All trademarks and copyrights belong to their owners. The game may change or disappear at any time.",
  displayUrlHref: "https://olivers.tools/kart/",
  difficulty: "easy",
  genres: [],
  minPlayers: 2,
  maxPlayers: 8,
  play: {
    kind: "external",
    frameOrigins: origins("https://olivers.tools/"),
    // Opening an unused room id creates a private room; ids are 6-12 characters.
    createRoom: async () => ({ code: randomRoomId().slice(0, 12) }),
    // No name: the site reserves each one worldwide and stops players whose name
    // is taken, so let it pick.
    joinUrl: (room) =>
      `https://olivers.tools/kart/?${new URLSearchParams({ room: roomField(room, "code") })}`,
  },
};

export const EXTERNAL_GAMES: readonly ExternalCatalogGame[] = [
  beanbag,
  doodleguesser,
  letterderby,
  ...jklmGames,
  songless,
  curvytron,
  marioKart64,
  ...buddyBoardGames,
  fishbowl,
  justone,
  longwave,
  ...netgamesioGames,
  ...outOfContextGames,
  qwiqwit,
];
