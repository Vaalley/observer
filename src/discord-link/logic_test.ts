import { decide, parseMemberList, renamesOf, usedInvites } from "./logic.ts";
import { LinkStore, type OpenInvite } from "./store.ts";

function assertEqual<T>(actual: T, expected: T): void {
	const a = JSON.stringify(actual);
	const e = JSON.stringify(expected);
	if (a !== e) throw new Error(`Expected ${e}, got ${a}`);
}

const UUID = "00000000-0000-4000-8000-000000000001";
const NOW = 1_000_000;

function open(overrides: Partial<OpenInvite> = {}): OpenInvite {
	return {
		code: "abc",
		url: "https://discord.gg/abc",
		expiresAt: NOW + 300_000,
		name: "ExamplePlayer",
		...overrides,
	};
}

const base = {
	uuid: UUID,
	name: "ExamplePlayer",
	linkedUuids: new Set<string>(),
	takenNames: new Set<string>(),
	invites: {},
	liveCodes: new Set<string>(),
	now: NOW,
};

Deno.test("a new player gets a new invite", () => {
	assertEqual(decide(base), { kind: "create" });
});

Deno.test("a player who already linked is refused", () => {
	assertEqual(decide({ ...base, linkedUuids: new Set([UUID]) }), {
		kind: "refuse",
		reason: "already_joined",
	});
});

Deno.test("a name someone in the server already goes by is refused, whatever its case", () => {
	assertEqual(decide({ ...base, takenNames: new Set(["exampleplayer"]) }), {
		kind: "refuse",
		reason: "already_joined",
	});
});

Deno.test("a valid invite is handed out again", () => {
	const invite = open();
	assertEqual(
		decide({ ...base, invites: { [UUID]: invite }, liveCodes: new Set(["abc"]) }),
		{ kind: "reuse", invite },
	);
});

Deno.test("an expired or deleted invite is replaced", () => {
	const live = new Set(["abc"]);
	assertEqual(
		decide({ ...base, invites: { [UUID]: open({ expiresAt: NOW }) }, liveCodes: live }).kind,
		"create",
	);
	assertEqual(
		decide({ ...base, invites: { [UUID]: open() }, liveCodes: new Set() }).kind,
		"create",
	);
});

Deno.test("an invite that is gone or has a use is the one a new member came through", () => {
	const invites = { [UUID]: open() };
	assertEqual(usedInvites(invites, new Map([["abc", 0]]), NOW).length, 0);
	assertEqual(usedInvites(invites, new Map([["abc", 1]]), NOW).length, 1);
	assertEqual(usedInvites(invites, new Map(), NOW).length, 1);
});

Deno.test("an invite that expired long ago is not counted as used", () => {
	const invites = { [UUID]: open({ expiresAt: NOW - 60_000 }) };
	assertEqual(usedInvites(invites, new Map(), NOW).length, 0);
});

Deno.test("renames list only players whose name changed", () => {
	const links = {
		"1": { uuid: UUID, name: "Old", linkedAt: 0 },
		"2": { uuid: "00000000-0000-4000-8000-000000000002", name: "Same", linkedAt: 0 },
		"3": { uuid: "00000000-0000-4000-8000-000000000003", name: "Unknown", linkedAt: 0 },
	};
	const current = { [UUID]: "New", "00000000-0000-4000-8000-000000000002": "Same" };
	assertEqual(renamesOf(links, current), [{ discordId: "1", uuid: UUID, from: "Old", to: "New" }]);
});

Deno.test("a member list is read from its pasted form", () => {
	const text = [
		"Discord ID | Minecaft UUID + Current username",
		"111111111111111111\t00000000-0000-4000-8000-000000000004 PlayerOne",
		"",
		"222222222222222222\t00000000-0000-4000-8000-00000000000A PlayerTwo",
		"not a row at all",
	].join("\r\n");
	assertEqual(parseMemberList(text), [
		{
			discordId: "111111111111111111",
			uuid: "00000000-0000-4000-8000-000000000004",
			name: "PlayerOne",
		},
		{
			discordId: "222222222222222222",
			uuid: "00000000-0000-4000-8000-00000000000a",
			name: "PlayerTwo",
		},
	]);
});

Deno.test("links survive a save and a load, and a missing file is empty", async () => {
	const dir = await Deno.makeTempDir();
	try {
		const path = `${dir}/nested/links.json`;
		assertEqual((await LinkStore.load(path)).linkedUuids().size, 0);
		const store = await LinkStore.load(path);
		store.data.invites[UUID] = open();
		store.addLink("42", { uuid: UUID, name: "ExamplePlayer", linkedAt: 5 });
		await store.save();
		const again = await LinkStore.load(path);
		assertEqual(again.discordIdOf(UUID), "42");
		assertEqual(again.data.links["42"]?.name, "ExamplePlayer");
		assertEqual(Object.keys(again.data.invites).length, 0);
	} finally {
		await Deno.remove(dir, { recursive: true });
	}
});
