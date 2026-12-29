/** One Discord account linked to one Minecraft player. */
export interface Link {
	uuid: string;
	name: string;
	linkedAt: number;
}

/** An invite Observer made for a player and has not seen used yet. */
export interface OpenInvite {
	code: string;
	url: string;
	expiresAt: number;
	name: string;
}

export interface LinkData {
	/** Discord user id -> the Minecraft player they are. */
	links: Record<string, Link>;
	/** Minecraft uuid -> the open invite made for them. */
	invites: Record<string, OpenInvite>;
	/** When usernames were last compared with the server's, in ms. */
	lastNameCheck: number;
}

function emptyData(): LinkData {
	return { links: {}, invites: {}, lastNameCheck: 0 };
}

/**
 * Which Discord account is which Minecraft player. Kept in a local JSON file that only this
 * process reads and writes; nothing serves it. Writes are queued and land atomically.
 */
export class LinkStore {
	#queue: Promise<void> = Promise.resolve();

	constructor(readonly path: string, readonly data: LinkData = emptyData()) {}

	static async load(path: string): Promise<LinkStore> {
		let text: string;
		try {
			text = await Deno.readTextFile(path);
		} catch (error) {
			if (error instanceof Deno.errors.NotFound) return new LinkStore(path);
			throw error;
		}
		const parsed = JSON.parse(text) as Partial<LinkData>;
		return new LinkStore(path, {
			links: parsed.links ?? {},
			invites: parsed.invites ?? {},
			lastNameCheck: parsed.lastNameCheck ?? 0,
		});
	}

	/** Writes the file; calls queue up so two saves never interleave. */
	save(): Promise<void> {
		this.#queue = this.#queue.then(() => this.#write());
		return this.#queue;
	}

	async #write(): Promise<void> {
		const slash = this.path.lastIndexOf("/");
		if (slash > 0) await Deno.mkdir(this.path.slice(0, slash), { recursive: true });
		const temp = `${this.path}.tmp`;
		await Deno.writeTextFile(temp, JSON.stringify(this.data, null, "\t") + "\n");
		await Deno.rename(temp, this.path);
	}

	linkedUuids(): Set<string> {
		return new Set(Object.values(this.data.links).map((link) => link.uuid));
	}

	/** The Discord id linked to [uuid], if any. */
	discordIdOf(uuid: string): string | undefined {
		return Object.entries(this.data.links).find(([, link]) => link.uuid === uuid)?.[0];
	}

	addLink(discordId: string, link: Link): void {
		this.data.links[discordId] = link;
		delete this.data.invites[link.uuid];
	}
}
