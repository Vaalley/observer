import type { Client } from "discord.js";
import { config } from "../config.ts";
import { fetchNames } from "../conduit/client.ts";
import { renamesOf } from "./logic.ts";
import type { LinkStore } from "./store.ts";

const CHECK_EVERY_MS = 30 * 24 * 60 * 60 * 1000;
const POLL_MS = 60 * 60 * 1000;

/** Once a month, compares every linked player's Minecraft username with the one on file. */
export function startNameChecks(client: Client, store: LinkStore) {
	const tick = async () => {
		if (Date.now() - store.data.lastNameCheck < CHECK_EVERY_MS) return;
		try {
			await checkNames(client, store);
		} catch (error) {
			console.error("Monthly username check failed:", error);
		}
	};
	setInterval(tick, POLL_MS);
	tick();
}

export async function checkNames(client: Client, store: LinkStore) {
	const uuids = [...store.linkedUuids()];
	const current = await fetchNames(uuids);
	const guild = await client.guilds.fetch(config.guildId);
	for (const rename of renamesOf(store.data.links, current)) {
		const link = store.data.links[rename.discordId];
		if (!link) continue;
		console.info(`${rename.from} is now ${rename.to}`);
		try {
			const member = await guild.members.fetch(rename.discordId);
			// Someone who picked their own nickname since keeps it.
			if (!member.nickname || member.nickname.toLowerCase() === rename.from.toLowerCase()) {
				await member.setNickname(rename.to, "Minecraft username changed");
			}
		} catch (error) {
			console.error(`Could not rename ${rename.discordId} to ${rename.to}:`, error);
		}
		link.name = rename.to;
	}
	store.data.lastNameCheck = Date.now();
	await store.save();
}
