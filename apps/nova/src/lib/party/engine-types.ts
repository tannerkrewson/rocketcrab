import type { MemberId } from "@rocketcrab/protocol";
import type { TransportConnectionState } from "@rocketcrab/core";
import { type PartyTransportFactory, type Scheduler } from "@rocketcrab/party";
import { type ChannelPort } from "../runtime-host";
import type { ArenaLogEntry } from "../arena/types";
import type { ExternalRoom } from "../catalog";
import { type PartyLifecycleSource } from "./lifecycle";
import type { TurnCredentialsResult } from "./turn-creds";
import type { ClaimPartyCode } from "./party-code";
import type { PlayerLimits } from "./player-limits";

export interface PartyRuntimeSeams {
  createChannel?: () => { port1: ChannelPort; port2: unknown };
  waitForFrameLoad?: (iframe: HTMLIFrameElement) => Promise<void>;
  bootstrapTimeoutMs?: number;
}

export type PartySecretDerivation = (secret: string) => Promise<{
  readonly secret: string;
  readonly roomId: string;
  readonly password: string;
  readonly sessionId: string;
}>;

export interface PartyMemberView {
  readonly memberId: MemberId;
  readonly displayName: string;
  readonly isSelf: boolean;
  readonly connectionId: string | null;
  readonly connected: boolean;
  readonly isHost: boolean;
  readonly transferState:
    | "none"
    | "waiting"
    | "transferring"
    | "complete"
    | "failed"
    | "incompatible";
  /** Transfer fraction in [0, 1], or null when not transferring. */
  readonly transferProgress: number | null;
  /** Human detail: byte progress or the failure reason. */
  readonly transferDetail: string | null;
  /** True once the player's game loaded + registered. */
  readonly ready: boolean;
}

export interface PartyDiagnostics {
  readonly connectionState: TransportConnectionState;
  readonly selfConnectionId: string;
  readonly room: string;
  readonly sessionId: string | null;
  /** Whether the room's signaling socket is open, or null if unknown. */
  readonly signalingConnected: boolean | null;
  readonly joinErrors: Array<{ category: string; message: string }> | null;
  readonly peers: Array<{
    memberId: string;
    connectionId: string;
    displayName?: string;
    /** True when the pair runs on the edge tunnel. */
    tunnelled?: boolean;
  }>;
  readonly lastQuality: Array<{ memberId: string; pingMs: number | null; sampledAt: number }>;
  /**
   * "configured" means minted credentials are in use; "unavailable" means minting
   * failed and transport continued without TURN. A null value means setup has
   * yet to attempt minting or uses an injected factory.
   */
  readonly turn: "configured" | "unavailable" | null;
}

export interface PartyNotice {
  readonly id: string;
  readonly level: "info" | "warn" | "error";
  /** Stable kebab-case name, sent to analytics instead of the message. */
  readonly code: string;
  readonly message: string;
}

/**
 * Generic tunnel fallback alert; transport hooks do not identify individual peers.
 * A terminal failure clears on peer admission, retry, or leave.
 */
export type PeerLinkStatus = "connecting" | "failed" | null;

export type PartyPhase =
  | "idle"
  | "creating"
  | "joining"
  | "lobby"
  | "starting"
  | "switching"
  | "playing"
  | "reconnecting"
  | "removed"
  | "error";

/** True once there is a party to leave, unlike setup, failure, and removal. */
export function isInParty(phase: PartyPhase): boolean {
  return (
    phase === "lobby" ||
    phase === "starting" ||
    phase === "switching" ||
    phase === "playing" ||
    phase === "reconnecting"
  );
}

/**
 * Invite discovery versus waiting for the first private-room peer.
 * Null outside the joining phase.
 */
export type JoinStage = "discovering" | "connecting" | null;

/** A Nova game: its HTML runs in Nova's runtime on every device. */
export interface NovaPartyGame extends PlayerLimits {
  readonly kind: "nova";
  readonly gameId: string;
  readonly title: string;
}

/** An external game: one room on the game's own server, embedded by iframe. */
export interface ExternalPartyGame extends PlayerLimits {
  readonly kind: "external";
  readonly gameId: string;
  readonly title: string;
  readonly room: ExternalRoom;
  /** The member who created the room; they join as the external game's host. */
  readonly creatorMemberId: string;
  /** Increments to remount the external iframe (reload). */
  readonly frameEpoch: number;
}

export type PartyGame = NovaPartyGame | ExternalPartyGame;

/** What a host can pick: a Nova game's source, or an external game by id. */
export type PartyGameSelection =
  | (PartySourceSpec & { readonly kind?: "nova" })
  | { readonly kind: "external"; readonly gameId: string };

export interface PartyEngineState {
  readonly phase: PartyPhase;
  readonly switchingGame?: boolean;
  /** Title of the external game whose room this host is creating. */
  readonly settingUpGame?: string | null;
  /** Human-readable progress for the creating/joining phases. */
  readonly phaseDetail: string | null;
  readonly joinStage: JoinStage;
  /** Attempts since the last connected state. */
  readonly reconnectAttempts: number;
  readonly role: "creator" | "joiner" | null;
  readonly memberId: MemberId;
  readonly displayName: string;
  /** The selected game, with its player limits once they are known. */
  readonly game: PartyGame | null;
  /** Lobby text when the party is outside the game's player range. */
  readonly playerLimitNotice: string | null;
  readonly members: readonly PartyMemberView[];
  readonly hostMemberId: MemberId | null;
  readonly amHost: boolean;
  /** Current internal authority — DIAGNOSTIC ONLY. */
  readonly authorityMemberId: MemberId | null;
  readonly inviteUrl: string | null;
  /** This party's four-letter code once claimed (`rocketcrab.com/abcd`). */
  readonly partyCode: string | null;
  readonly connectionState: TransportConnectionState;
  readonly canStart: boolean;
  readonly startBlockedReason: string | null;
  readonly endedReason: string | null;
  /** Non-null when the host removed this member from the party. */
  readonly removedReason: string | null;
  readonly diagnostics: PartyDiagnostics | null;
  readonly signalingOutage?: boolean;
  readonly notices: readonly PartyNotice[];
  readonly lastError: string | null;
  readonly setupFailureCode?: "room-full" | "decrypt-failed" | null;
  readonly peerLink: PeerLinkStatus;
  /** Nova games shared in this party session, most recent first. */
  readonly sharedGames: readonly SharedPartyGame[];
  /** Games other members offered for the host to pick. */
  readonly offeredGames: readonly OfferedPartyGame[];
  /** This player's answer to the share prompt, or null before answering. */
  readonly myOffer: { readonly gameIds: readonly string[]; readonly saveable: boolean } | null;
  readonly runtimeLogs: readonly ArenaLogEntry[];
}

/** Omitted dependencies use the browser lifecycle, Trystero transport, and runtime bridge. */
export interface PartyEngineConfig {
  transportFactory?: PartyTransportFactory;
  runtimeOrigin?: string;
  seams?: PartyRuntimeSeams;
  /** Override the page identity, e.g. for multiple test engines. */
  identity?: { memberId: string; displayName: string };
  schedule?: Scheduler;
  /** Wall-clock override for credential leases (deterministic tests). */
  now?: () => number;
  /** Page-lifecycle events (default: real browser events; tests inject). */
  lifecycle?: PartyLifecycleSource;
  derive?: PartySecretDerivation;
  /**
   * Timeout for the first private-room peer (default 15 s).
   * Signaling alone must not open an apparently connected, empty joiner lobby.
   */
  peerConnectTimeoutMs?: number;
  /** Adapter diagnostics (Trystero getDiagnostics); duck-typed when present. */
  diagnostics?: () => unknown;
  /**
   * Override credential minting. Ignored when transportFactory is injected,
   * because injected factories own transport construction.
   */
  turnCreds?: () => Promise<TurnCredentialsResult>;
  /**
   * Override party-code claims; null disables codes. Defaults to the Worker,
   * or to null when transportFactory is injected.
   */
  partyCode?: ClaimPartyCode | null;
}

/**
 * A Nova game shared in this party (selected by a host and verified by
 * hash), so players can save it to their own games. Remembered only for the
 * party session; the source itself is read with `sharedGameSource`.
 */
export interface SharedPartyGame {
  readonly gameId: string;
  readonly title: string;
  readonly apiVersion?: number;
  readonly sourceSha256: string;
  /** Display name of the host who shared it, if known. */
  readonly sharedBy: string | null;
  /** True when this player shared it (it is already theirs). */
  readonly sharedBySelf: boolean;
  /** Whether its owner lets players save a copy. */
  readonly saveable: boolean;
}

export interface SharedPartyGameSource extends SharedPartyGame {
  readonly source: string;
}

export interface PartySourceSpec {
  readonly gameId: string;
  readonly title: string;
  readonly source: string;
  readonly apiVersion?: number;
  /** False when the game's owner doesn't let players save copies. */
  readonly saveable?: boolean;
}

/** A game another member offered for the host to pick. */
export interface OfferedPartyGame {
  readonly memberId: MemberId;
  readonly sharedBy: string;
  readonly gameId: string;
  readonly title: string;
}
