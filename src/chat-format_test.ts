import { describeAttachment } from "./chat-format.ts";

function assertEqual(actual: unknown, expected: unknown) {
	const [a, e] = [JSON.stringify(actual), JSON.stringify(expected)];
	if (a !== e) throw new Error(`Expected ${e}, got ${a}`);
}

Deno.test("a file is described by its media kind and extension", () => {
	assertEqual(describeAttachment({ name: "cat.PNG", contentType: "image/png" }), {
		kind: "image",
		extension: "png",
	});
	assertEqual(describeAttachment({ name: "voice.ogg", contentType: "audio/ogg" }), {
		kind: "audio",
		extension: "ogg",
	});
	assertEqual(describeAttachment({ name: "clip.mp4", contentType: "video/mp4" }), {
		kind: "video",
		extension: "mp4",
	});
	assertEqual(describeAttachment({ name: "world.tar.zip", contentType: "application/zip" }), {
		kind: "file",
		extension: "zip",
	});
});

Deno.test("a file without a type or extension is a plain file", () => {
	assertEqual(describeAttachment({ name: "README", contentType: null }), { kind: "file" });
});
