import type { Link, OpenInvite } from "./store.ts";

/** What to do with a player who asked for an invite. */
export type Decision =
	| { kind: "refuse"; reason: "already_joined" }
	| { kind: "reuse"; invite: OpenInvite }
	| { kind: "create" };

export interface DecideInput {
	uuid: string;
	name: string;
	/** Minecraft uuids that already have a Discord account linked. */
	linkedUuids: ReadonlySet<string>;
	/** Lowercased nicknames and usernames of everyone in the server. */
	takenNames: ReadonlySet<string>;
	/** Open invites, by uuid. */
	invites: Readonly<Record<string, OpenInvite>>;
	/** Codes of the invites that still exist in the server. */
	liveCodes: ReadonlySet<string>;
	now: number;
}

/** Joined already, or an invite that still works, or time for a new one. */
export function decide(input: DecideInput): Decision {
	if (input.linkedUuids.has(input.uuid)) return { kind: "refuse", reason: "already_joined" };
	if (input.takenNames.has(input.name.toLowerCase())) {
		return { kind: "refuse", reason: "already_joined" };
	}
	const open = input.invites[input.uuid];
	if (open && open.expiresAt > input.now && input.liveCodes.has(open.code)) {
		return { kind: "reuse", invite: open };
	}
	return { kind: "create" };
}

/** An invite that vanishes the moment it is used is still counted as unused this long after expiry. */
const EXPIRY_GRACE_MS = 5_000;

/**
 * The open invites a new member could have come through: ones that are gone from the server (a
 * single-use invite is deleted when used) or already show a use, and had not expired.
 */
export function usedInvites(
	invites: Readonly<Record<string, OpenInvite>>,
	usesByCode: ReadonlyMap<string, number>,
	now: number,
): OpenInvite[] {
	return Object.values(invites).filter((invite) => {
		if (invite.expiresAt + EXPIRY_GRACE_MS < now) return false;
		const uses = usesByCode.get(invite.code);
		return uses === undefined || uses >= 1;
	});
}

export interface Rename {
	discordId: string;
	uuid: string;
	from: string;
	to: string;
}

/** The links whose player now goes by another name. Unknown uuids are left alone. */
export function renamesOf(
	links: Readonly<Record<string, Link>>,
	currentNames: Readonly<Record<string, string>>,
): Rename[] {
	const renames: Rename[] = [];
	for (const [discordId, link] of Object.entries(links)) {
		const to = currentNames[link.uuid];
		if (to && to !== link.name) renames.push({ discordId, uuid: link.uuid, from: link.name, to });
	}
	return renames;
}

/** Parses the "discord id, uuid, username" lines of a member list; blank and header lines are skipped. */
export function parseMemberList(text: string): { discordId: string; uuid: string; name: string }[] {
	const rows: { discordId: string; uuid: string; name: string }[] = [];
	for (const line of text.split(/\r?\n/)) {
		const parts = line.trim().split(/[\s|]+/).filter((part) => part !== "");
		const [discordId, uuid, name] = parts;
		if (!discordId || !uuid || !name || parts.length !== 3) continue;
		if (!/^\d{15,22}$/.test(discordId)) continue;
		if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(uuid)) continue;
		rows.push({ discordId, uuid: uuid.toLowerCase(), name });
	}
	return rows;
}
