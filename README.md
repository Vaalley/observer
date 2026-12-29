# MCTraveler - Observer

Observer is the Discord bot for the MCTraveler Minecraft server. It gives admins and players tools
to interact with the server from Discord.

The Minecraft side lives in [conduit](https://github.com/Vaalley/conduit).

## Requirements

- [Deno](https://deno.com/) 2.9+
- A Discord application with a bot user

## Setup

```sh
cp .env.example .env
```

Fill in `DISCORD_TOKEN`, `DISCORD_APP_ID` and `DISCORD_GUILD_ID`. Only the token is secret; see
[.env.example](.env.example) for where each value comes from.

If you want the two-way game chat bridge, also set `DISCORD_CHAT_CHANNEL_ID` to a Discord text
channel ID.

The `/livestatus` command needs Firebase configured, just like `/features`. Its status embed
includes uptime, world time/weather, session lengths, and today's peak. Run `deno task deploy` after
pulling this change because it adds a command.

`/passport <player>` and `/leaderboard [by]` read travel passports from Conduit (`CONDUIT_URL` and
`CONDUIT_TOKEN`); they also need `deno task deploy` once after pulling. `/postcards setup` needs
Firebase configured like `/livestatus` and also needs `deno task deploy`.

Then invite the bot to the server, replacing the id with your `DISCORD_APP_ID`:

```
https://discord.com/oauth2/authorize?client_id=DISCORD_APP_ID&permissions=3072&scope=bot%20applications.commands
```

The `applications.commands` scope is required, otherwise registering commands fails with
`403 Missing Access`. The `Send Messages` and `View Channel` permissions are needed for the chat
bridge; you can use `permissions=0` if you only need the slash commands.

## /discord invites

Players run `/discord` in game. Observer polls Conduit for those requests, makes a single-use invite
that expires after 10 minutes (the same one again if they ask before then), and Conduit shows it to
the player. Someone joining through it gets the Traveler role and their Minecraft username as
nickname. Observer refuses a player who already has a linked account, or whose name someone in the
server already goes by.

Set `DISCORD_TRAVELER_ROLE_ID` (and, optionally, `DISCORD_INVITE_CHANNEL_ID`) in `.env`. In the
Developer Portal, switch on the **Server Members Intent** (Bot > Privileged Gateway Intents). The
bot needs the Create Invite, Manage Server, Manage Roles and Manage Nicknames permissions, and its
role must sit above Traveler; Discord does not let it rename the server owner or anyone above it.
The invite link in the section above only asks for Send Messages and View Channel, so re-invite the
bot with `permissions=402656289` (or grant them in Server Settings > Roles).

Links live in `data/links.json`, a private local file (gitignored, mounted into Docker as `./data`).
To seed it with people who are already in the server, put one `<discord id> <uuid> <username>` per
line in a file and run:

```sh
deno task import-links data/existing-members.tsv
```

Once a month Observer compares every linked player's username with Conduit's and updates their
Discord nickname when it has changed (unless they have picked a nickname of their own since).

## Register slash commands

Run once, and again whenever commands change:

```sh
deno task deploy
```

## Run

```sh
deno task start
```

Or with auto-reload while developing:

```sh
deno task dev
```

## Adding a command

1. Create `src/commands/<name>.ts` exporting a `Command`:

```ts
import { MessageFlags, SlashCommandBuilder } from "discord.js";
import type { Command } from "../command.ts";

export const hello: Command = {
	data: new SlashCommandBuilder()
		.setName("hello")
		.setDescription("Say hello"),
	async execute(interaction) {
		await interaction.reply({ content: "Hi!", flags: MessageFlags.Ephemeral });
	},
};
```

2. Register it in the table in `src/commands/mod.ts`:

```ts
import { hello } from "./hello.ts";

export const commands: Record<string, Command> = {
	status,
	hello,
};
```

The table key must match `setName(...)`; `src/main.ts` looks commands up by the name Discord sends.

3. Push the new command definition to Discord, then restart the bot:

```sh
deno task deploy
deno task start
```

`deno task deploy` is only needed when a command's _definition_ changes (name, description,
options). Editing `execute` logic just needs a restart, or nothing at all under `deno task dev`.

Throwing inside `execute` is fine: `src/main.ts` catches it, logs it, and replies with a generic
error instead of leaving the interaction hanging.

If a command needs a Discord permission the bot does not have yet, re-invite it with that permission
— the invite URL above requests none.

## Agent skills

This repo uses [mattpocock/skills](https://github.com/mattpocock/skills), installed in
`.claude/skills/` and pinned by `skills-lock.json`. Repo config for them lives in `docs/agents/` and
is summarised in [AGENTS.md](AGENTS.md). Issues are tracked as GitHub issues on this repo.

The core loop, for any change worth more than a one-liner:

| Step     | Skill              | What it does                                       |
| -------- | ------------------ | -------------------------------------------------- |
| 1. Align | `/grill-with-docs` | Interviews you; records terms in `CONTEXT.md`/ADRs |
| 2. Spec  | `/to-spec`         | Freezes the discussion into an issue               |
| 3. Slice | `/to-tickets`      | Splits the spec into single-session tickets        |
| 4. Build | `/implement`       | Works a ticket, then runs `/code-review` on it     |

`/ask-matt` picks the right skill when you are unsure. Update them with `npx skills@latest update`.

## Deploying to Production

To deploy updates to the dedicated server:

```sh
cd /root/observer
git pull

# Run once if command definitions (names, descriptions, options) changed:
docker compose run --rm observer deno task deploy

# Rebuild and restart the container:
docker compose up -d --build
```

## License

See [LICENSE](LICENSE).
