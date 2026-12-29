import type { BroadcastAttachment } from "../chat-format.ts";
import { config } from "../config.ts";

export interface PlayerSession {
	name: string;
	joinedAt: number | null;
}

export interface StatusResponse {
	online: number;
	players: string[];
	tps: number;
	sessions?: PlayerSession[];
	startedAt?: number;
	minecraftVersion?: string;
	modVersion?: string;
	dayTime?: number;
	raining?: boolean;
	thundering?: boolean;
}

export interface ChatMessage {
	timestamp: number;
	sender: string;
	content: string;
}

export interface PassportRegion {
	id: string;
	title: string;
	embassy: boolean;
	owner: string | null;
	at: number;
}

export interface PassportDistance {
	walk: number;
	ride: number;
	fly: number;
	swim: number;
	total: number;
}

export interface PassportResponse {
	name: string;
	firstJoin: number;
	/** The month of [firstJoin] is unknown. */
	firstJoinYearOnly?: boolean;
	biomes: string[];
	biomeCount: number;
	biomeTotal: number;
	dimensions: string[];
	regions: PassportRegion[];
	distance: PassportDistance;
	deaths: number;
	crystalTrips: number;
	postcards: number;
	blocksMined: number;
	stamps: PassportStamp[];
	rank: {
		distance: number;
		biomes: number;
		embassies: number;
		mined: number;
	};
}

export interface PassportStamp {
	id: string;
	title: string;
	description: string;
	icon: string;
	at: number;
}

export type LeaderboardMetric = "distance" | "biomes" | "embassies" | "stamps" | "mined";

export interface RegionRef {
	id: string;
	title: string;
	embassy: boolean;
	owner: string | null;
}

export interface PostcardEvent {
	type: "postcard";
	at: number;
	player: string;
	dimension: string;
	biome: string;
	region?: RegionRef | null;
	x: number;
	y: number;
	z: number;
	dayTime: number;
	raining: boolean;
	thundering: boolean;
	caption?: string | null;
}

export interface StampEvent {
	type: "stamp";
	at: number;
	player: string;
	stamp: Omit<PassportStamp, "at">;
}

export type PassportEvent = PostcardEvent | StampEvent;

export interface TopEntry {
	name: string;
	value: number;
}

interface ChatResponse {
	messages: ChatMessage[];
}

interface TopResponse {
	by: LeaderboardMetric;
	entries: TopEntry[];
}

interface BroadcastRequest {
	sender: string;
	content: string;
	/** Colours the name gold in game. */
	donator: boolean;
	/** The Discord message, which the attachment links open. */
	messageUrl: string;
	attachments: BroadcastAttachment[];
}

const CONDUIT_TIMEOUT_MS = 5_000;

function ensureToken(): string {
	if (!config.conduitToken) throw new Error("CONDUIT_TOKEN is not set");
	return config.conduitToken;
}

export async function fetchStatus(): Promise<StatusResponse> {
	const response = await fetch(`${config.conduitUrl}/status`, {
		headers: { Authorization: `Bearer ${ensureToken()}` },
		signal: AbortSignal.timeout(CONDUIT_TIMEOUT_MS),
	});
	if (!response.ok) {
		throw new Error(`Conduit returned ${response.status}`);
	}
	return await response.json() as StatusResponse;
}

export async function sendBroadcast(broadcast: BroadcastRequest): Promise<void> {
	const response = await fetch(`${config.conduitUrl}/broadcast`, {
		method: "POST",
		headers: {
			Authorization: `Bearer ${ensureToken()}`,
			"Content-Type": "application/json",
		},
		body: JSON.stringify(broadcast),
		signal: AbortSignal.timeout(CONDUIT_TIMEOUT_MS),
	});
	if (!response.ok) {
		throw new Error(`Conduit returned ${response.status}`);
	}
}

export async function fetchChat(since: number): Promise<ChatMessage[]> {
	const response = await fetch(`${config.conduitUrl}/chat?since=${since}`, {
		headers: { Authorization: `Bearer ${ensureToken()}` },
		signal: AbortSignal.timeout(CONDUIT_TIMEOUT_MS),
	});
	if (!response.ok) {
		throw new Error(`Conduit returned ${response.status}`);
	}
	const body = await response.json() as ChatResponse;
	return body.messages;
}

export async function fetchPassport(name: string): Promise<PassportResponse | null> {
	const response = await fetch(
		`${config.conduitUrl}/passport?name=${encodeURIComponent(name)}`,
		{
			headers: { Authorization: `Bearer ${ensureToken()}` },
			signal: AbortSignal.timeout(CONDUIT_TIMEOUT_MS),
		},
	);
	if (response.status === 404) return null;
	if (!response.ok) {
		throw new Error(`Conduit returned ${response.status}`);
	}
	return await response.json() as PassportResponse;
}

export async function fetchTop(
	by: LeaderboardMetric,
	limit = 10,
): Promise<TopEntry[]> {
	const response = await fetch(`${config.conduitUrl}/passports/top?by=${by}&limit=${limit}`, {
		headers: { Authorization: `Bearer ${ensureToken()}` },
		signal: AbortSignal.timeout(CONDUIT_TIMEOUT_MS),
	});
	if (!response.ok) {
		throw new Error(`Conduit returned ${response.status}`);
	}
	const body = await response.json() as TopResponse;
	return body.entries;
}

export async function fetchEvents(
	since: number,
): Promise<{ events: PassportEvent[]; now: number }> {
	const response = await fetch(`${config.conduitUrl}/events?since=${since}`, {
		headers: { Authorization: `Bearer ${ensureToken()}` },
		signal: AbortSignal.timeout(CONDUIT_TIMEOUT_MS),
	});
	if (!response.ok) {
		throw new Error(`Conduit returned ${response.status}`);
	}
	return await response.json() as { events: PassportEvent[]; now: number };
}

/** A player who ran `/discord` and is waiting for an invite link. */
export interface DiscordRequest {
	uuid: string;
	name: string;
}

/** What Observer tells Conduit about a waiting request. */
export type DiscordAnswer =
	| { status: "invite"; url: string; expiresAt: number }
	| { status: "refused"; reason: string };

/** The players waiting for an invite; Conduit hands each one out only once. */
export async function fetchDiscordRequests(): Promise<DiscordRequest[]> {
	const response = await fetch(`${config.conduitUrl}/discord/requests`, {
		headers: { Authorization: `Bearer ${ensureToken()}` },
		signal: AbortSignal.timeout(CONDUIT_TIMEOUT_MS),
	});
	if (!response.ok) {
		throw new Error(`Conduit returned ${response.status}`);
	}
	return (await response.json() as { requests: DiscordRequest[] }).requests;
}

/** Answers a waiting request. False when Conduit no longer has it (the player left or it timed out). */
export async function answerDiscordRequest(
	uuid: string,
	answer: DiscordAnswer,
): Promise<boolean> {
	const response = await fetch(`${config.conduitUrl}/discord/respond`, {
		method: "POST",
		headers: {
			Authorization: `Bearer ${ensureToken()}`,
			"Content-Type": "application/json",
		},
		body: JSON.stringify({ uuid, ...answer }),
		signal: AbortSignal.timeout(CONDUIT_TIMEOUT_MS),
	});
	if (response.status === 404) return false;
	if (!response.ok) {
		throw new Error(`Conduit returned ${response.status}`);
	}
	return true;
}

const NAME_LOOKUP_BATCH = 50;

/** The current username of each uuid; uuids Conduit has never seen are missing from the result. */
export async function fetchNames(uuids: string[]): Promise<Record<string, string>> {
	const names: Record<string, string> = {};
	for (let i = 0; i < uuids.length; i += NAME_LOOKUP_BATCH) {
		const batch = uuids.slice(i, i + NAME_LOOKUP_BATCH);
		const response = await fetch(`${config.conduitUrl}/names?uuids=${batch.join(",")}`, {
			headers: { Authorization: `Bearer ${ensureToken()}` },
			signal: AbortSignal.timeout(CONDUIT_TIMEOUT_MS),
		});
		if (!response.ok) {
			throw new Error(`Conduit returned ${response.status}`);
		}
		Object.assign(names, (await response.json() as { names: Record<string, string> }).names);
	}
	return names;
}
