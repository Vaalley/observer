/** One file on a Discord message, as Conduit shows it in game: `[image.png]`. */
export interface BroadcastAttachment {
	kind: "image" | "audio" | "video" | "file";
	/** Without the dot; missing when the file name has none. */
	extension?: string;
}

export function describeAttachment(
	file: { name: string; contentType: string | null },
): BroadcastAttachment {
	const type = file.contentType?.split("/")[0];
	const kind = type === "image" || type === "audio" || type === "video" ? type : "file";
	const extension = /\.([A-Za-z0-9]{1,10})$/.exec(file.name)?.[1]?.toLowerCase();
	return extension ? { kind, extension } : { kind };
}
