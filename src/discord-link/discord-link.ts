import {
	BaseGuildTextChannel,
	type Client,
	Events,
	type Guild,
	type GuildMember,
} from "discord.js";
import { config } from "../config.ts";
import {
	answerDiscordRequest,
	type DiscordRequest,
	fetchDiscordRequests,
} from "../conduit/client.ts";
import { decide, usedInvites } from "./logic.ts";
import type { LinkStore } from "./store.ts";

const POLL_INTERVAL_MS = 3_000;
const INVITE_MAX_AGE_SECONDS = 10 * 60;
/** Discord can announce a join before it deletes the invite that was used, so look again a few times. */
const JOIN_LOOKUPS = 4;
const JOIN_LOOKUP_DELAY_MS = 1_500;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Works through one thing at a time, so two joins never claim the same invite. */
let busy: Promise<unknown> = Promise.resolve();
function serial<T>(task: () => Promise<T>): Promise<T> {
	const run = busy.then(task, task);
	busy = run.catch(() => {});
	return run;
}

/**
 * `/discord` in game (issue #26). Conduit queues each player's request; this polls for them,
 * makes a single-use 10-minute invite for the player (or hands back the one they still have),
 * and when someone joins through it, gives them the Traveler role and their Minecraft name.
 */
export function startDiscordLink(client: Client, store: LinkStore) {
	if (!config.travelerRoleId) {
		console.info("DISCORD_TRAVELER_ROLE_ID is not set; the /discord invite flow is disabled.");
		return;
	}
	client.on(Events.GuildMemberAdd, (member) => {
		if (member.guild.id !== config.guildId || member.user.bot) return;
		serial(() => handleJoin(member, store)).catch((error) =>
			console.error("Discord link join handler failed:", error)
		);
	});
	const poll = async () => {
		try {
			for (const request of await fetchDiscordRequests()) {
				await serial(() => handleRequest(client, store, request)).catch((error) =>
					console.error(`Invite request for ${request.name} failed:`, error)
				);
			}
		} catch (error) {
			console.error("Polling Conduit for invite requests failed:", error);
		} finally {
			setTimeout(poll, POLL_INTERVAL_MS);
		}
	};
	poll();
	console.info("Discord invite flow enabled");
}

async function handleRequest(client: Client, store: LinkStore, request: DiscordRequest) {
	const uuid = request.uuid.toLowerCase();
	const guild = await client.guilds.fetch(config.guildId);
	const now = Date.now();
	const [members, invites] = await Promise.all([guild.members.fetch(), guild.invites.fetch()]);

	// Drop what has expired, so the file does not fill with dead invites.
	for (const [owner, open] of Object.entries(store.data.invites)) {
		if (open.expiresAt <= now) delete store.data.invites[owner];
	}

	const takenNames = new Set<string>();
	for (const member of members.values()) {
		for (
			const name of [member.nickname, member.user.username, member.user.globalName]
		) {
			if (name) takenNames.add(name.toLowerCase());
		}
	}
	const decision = decide({
		uuid,
		name: request.name,
		linkedUuids: store.linkedUuids(),
		takenNames,
		invites: store.data.invites,
		liveCodes: new Set(invites.keys()),
		now,
	});

	if (decision.kind === "refuse") {
		console.info(`Refused an invite for ${request.name}: ${decision.reason}`);
		await answerDiscordRequest(uuid, { status: "refused", reason: decision.reason });
		return;
	}
	if (decision.kind === "reuse") {
		await answerDiscordRequest(uuid, {
			status: "invite",
			url: decision.invite.url,
			expiresAt: decision.invite.expiresAt,
		});
		return;
	}

	const channel = await inviteChannel(guild);
	const invite = await channel.createInvite({
		maxAge: INVITE_MAX_AGE_SECONDS,
		maxUses: 1,
		unique: true,
		reason: `/discord from ${request.name}`,
	});
	const expiresAt = invite.expiresTimestamp ?? now + INVITE_MAX_AGE_SECONDS * 1000;
	store.data.invites[uuid] = { code: invite.code, url: invite.url, expiresAt, name: request.name };
	await store.save();
	console.info(`Made an invite for ${request.name}`);
	await answerDiscordRequest(uuid, { status: "invite", url: invite.url, expiresAt });
}

/** Where invites point: the configured channel, else the rules or system channel. */
async function inviteChannel(guild: Guild): Promise<BaseGuildTextChannel> {
	const channel = config.inviteChannelId
		? await guild.channels.fetch(config.inviteChannelId)
		: (guild.rulesChannel ?? guild.systemChannel);
	if (!(channel instanceof BaseGuildTextChannel)) {
		throw new Error("No text channel to make invites in; set DISCORD_INVITE_CHANNEL_ID");
	}
	return channel;
}

async function handleJoin(member: GuildMember, store: LinkStore) {
	if (Object.keys(store.data.invites).length === 0) return;
	const guild = member.guild;
	for (let attempt = 0; attempt < JOIN_LOOKUPS; attempt++) {
		if (attempt > 0) await sleep(JOIN_LOOKUP_DELAY_MS);
		const live = await guild.invites.fetch();
		const uses = new Map([...live.values()].map((invite) => [invite.code, invite.uses ?? 0]));
		const candidates = usedInvites(store.data.invites, uses, Date.now());
		if (candidates.length === 0) continue;
		if (candidates.length > 1) {
			// Two of our invites were used at about the same time; there is no telling who used which.
			console.warn(
				`${member.user.tag} joined while ${candidates.length} invites were used at once ` +
					`(${candidates.map((c) => c.name).join(", ")}); link them by hand.`,
			);
			return;
		}
		const [used] = candidates;
		if (!used) continue;
		const uuid = Object.entries(store.data.invites).find(([, open]) => open.code === used.code)
			?.[0];
		if (!uuid) continue;
		await finishJoin(member, store, uuid, used.name);
		return;
	}
}

async function finishJoin(member: GuildMember, store: LinkStore, uuid: string, name: string) {
	// Record the link first: even if Discord refuses the role or nickname, they must not get a second invite.
	store.addLink(member.id, { uuid, name, linkedAt: Date.now() });
	await store.save();
	try {
		await member.roles.add(config.travelerRoleId, "Joined through their /discord invite");
	} catch (error) {
		console.error(`Could not give ${name} the Traveler role:`, error);
	}
	try {
		await member.setNickname(name, "Minecraft username");
	} catch (error) {
		console.error(`Could not set ${member.user.tag}'s nickname to ${name}:`, error);
	}
	console.info(`${member.user.tag} joined as ${name}`);
}
