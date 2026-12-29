import { Client, Events, GatewayIntentBits, MessageFlags, Partials } from "discord.js";
import { config } from "./config.ts";
import { commands } from "./commands/mod.ts";
import { handleChatBridgeMessage, startChatBridge } from "./chat-bridge.ts";
import { startLiveStatus } from "./live-status.ts";
import { startPassportEvents } from "./passport/events.ts";
import { handleSurveyButton, handleSurveyMessage, startSurveyReminders } from "./survey.ts";
import { FEEDBACK_MODAL_ID, handleFeedbackSubmit } from "./feedback.ts";
import { startDiscordLink } from "./discord-link/discord-link.ts";
import { startNameChecks } from "./discord-link/names.ts";
import { LinkStore } from "./discord-link/store.ts";

const linkStore = await LinkStore.load(config.linksFile);

const client = new Client({
	intents: [
		GatewayIntentBits.Guilds,
		GatewayIntentBits.GuildMessages,
		GatewayIntentBits.DirectMessages,
		GatewayIntentBits.MessageContent,
		// The invite flow sees who joins (privileged intent) and which invites were used.
		GatewayIntentBits.GuildMembers,
		GatewayIntentBits.GuildInvites,
	],
	partials: [Partials.Channel, Partials.Message],
	// Game chat is relayed verbatim, so nothing the bot sends may ping anyone by default.
	allowedMentions: { parse: [] },
});

client.once(Events.ClientReady, (ready) => {
	console.info(`Logged in as ${ready.user.tag}`);
	startChatBridge(client);
	startSurveyReminders(client);
	startLiveStatus(client);
	startPassportEvents(client);
	startDiscordLink(client, linkStore);
	startNameChecks(client, linkStore);
});

client.on(Events.MessageCreate, async (message) => {
	try {
		if (await handleChatBridgeMessage(message)) return;
		await handleSurveyMessage(message);
	} catch (error) {
		console.error("Message handler failed:", error);
	}
});

client.on(Events.InteractionCreate, async (interaction) => {
	if (interaction.isButton()) {
		try {
			const handled = await handleSurveyButton(interaction);
			if (!handled) return;
		} catch (error) {
			console.error("Survey button handler failed:", error);
			try {
				if (interaction.replied) {
					await interaction.followUp({
						content: "Something went wrong.",
						flags: MessageFlags.Ephemeral,
					});
				} else if (!interaction.deferred && !interaction.replied) {
					await interaction.reply({
						content: "Something went wrong.",
						flags: MessageFlags.Ephemeral,
					});
				} else {
					await interaction.editReply("Something went wrong.");
				}
			} catch (replyError) {
				console.error("Failed to send survey button error reply:", replyError);
			}
		}
		return;
	}

	if (interaction.isModalSubmit()) {
		if (interaction.customId !== FEEDBACK_MODAL_ID) return;
		try {
			await handleFeedbackSubmit(interaction);
		} catch (error) {
			console.error("Feedback modal handler failed:", error);
			try {
				if (interaction.replied) {
					await interaction.followUp({
						content: "Something went wrong.",
						flags: MessageFlags.Ephemeral,
					});
				} else if (interaction.deferred) {
					await interaction.editReply("Something went wrong.");
				} else {
					await interaction.reply({
						content: "Something went wrong.",
						flags: MessageFlags.Ephemeral,
					});
				}
			} catch (replyError) {
				console.error("Failed to send feedback modal error reply:", replyError);
			}
		}
		return;
	}

	if (!interaction.isChatInputCommand()) return;

	const command = commands[interaction.commandName];
	if (!command) {
		console.warn(`Unknown command: ${interaction.commandName}`);
		return;
	}

	try {
		await command.execute(interaction);
	} catch (error) {
		console.error(`Command ${interaction.commandName} failed:`, error);
		try {
			if (interaction.replied) {
				await interaction.followUp({
					content: "Something went wrong.",
					flags: MessageFlags.Ephemeral,
				});
			} else if (interaction.deferred) {
				await interaction.editReply("Something went wrong.");
			} else {
				await interaction.reply({
					content: "Something went wrong.",
					flags: MessageFlags.Ephemeral,
				});
			}
		} catch (replyError) {
			console.error("Failed to send error reply:", replyError);
		}
	}
});

await client.login(config.token);
