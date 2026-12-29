import { type Client, escapeMarkdown, type Message } from "discord.js";
import { describeAttachment } from "./chat-format.ts";
import { config } from "./config.ts";
import { fetchChat, sendBroadcast } from "./conduit/client.ts";

const CHAT_POLL_INTERVAL_MS = 1500;
const MAX_BROADCAST_LENGTH = 256;

function sanitize(text: string): string {
	return text
		.replaceAll(/[\r\n]/g, " ")
		.replaceAll("§", "")
		.slice(0, MAX_BROADCAST_LENGTH)
		.trim();
}

export function startChatBridge(client: Client) {
	const channelId = config.chatChannelId;
	if (!channelId) {
		console.info("DISCORD_CHAT_CHANNEL_ID not set; chat bridge disabled");
		return;
	}

	let lastPoll = Date.now();

	const poll = async () => {
		try {
			const messages = await fetchChat(lastPoll);
			const channel = await client.channels.fetch(channelId);
			if (!channel?.isSendable()) {
				console.warn(`Chat bridge channel ${channelId} is not sendable`);
				return;
			}

			for (const message of messages) {
				// Only the name is escaped: players may format their own messages.
				await channel.send(`${escapeMarkdown(message.sender)}: ${message.content}`);
			}

			if (messages.length > 0) {
				lastPoll = Math.max(...messages.map((message) => message.timestamp));
			}
		} catch (error) {
			console.error("Chat bridge poll failed:", error);
		}
	};

	const schedule = () => {
		setTimeout(() => {
			poll().finally(schedule);
		}, CHAT_POLL_INTERVAL_MS);
	};

	poll().finally(schedule);
}

export async function handleChatBridgeMessage(message: Message): Promise<boolean> {
	if (!config.chatChannelId || message.channelId !== config.chatChannelId) return false;
	if (message.author.bot) return false;
	if (message.author.id === message.client.user?.id) return false;

	const content = sanitize(message.cleanContent).trim();
	const attachments = [...message.attachments.values()].map(describeAttachment);
	if (content.length === 0 && attachments.length === 0) return false;

	const sender = sanitize(message.member?.displayName ?? message.author.displayName);
	try {
		await sendBroadcast({
			sender,
			content,
			donator: message.member?.roles.cache.has(config.donatorRoleId) ?? false,
			messageUrl: message.url,
			attachments,
		});
	} catch (error) {
		console.error("Chat bridge to game failed:", error);
	}
	return true;
}
