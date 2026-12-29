import { config } from "../src/config.ts";
import { parseMemberList } from "../src/discord-link/logic.ts";
import { LinkStore } from "../src/discord-link/store.ts";

// Seeds the links file from a list of "<discord id> <uuid> <username>" lines, one member per line.
// Existing links are left as they are, so it is safe to run again with a longer list.
//
//   deno task import-links data/existing-members.tsv

const file = Deno.args[0];
if (!file) {
	console.error("Usage: deno task import-links <file>");
	Deno.exit(1);
}

const rows = parseMemberList(await Deno.readTextFile(file));
const store = await LinkStore.load(config.linksFile);
let added = 0;
let skipped = 0;
for (const row of rows) {
	if (store.data.links[row.discordId] || store.discordIdOf(row.uuid)) {
		skipped++;
		continue;
	}
	store.addLink(row.discordId, { uuid: row.uuid, name: row.name, linkedAt: Date.now() });
	added++;
}
await store.save();
console.info(
	`Read ${rows.length} member(s): linked ${added}, skipped ${skipped} already linked. ` +
		`${Object.keys(store.data.links).length} link(s) in ${config.linksFile}`,
);
