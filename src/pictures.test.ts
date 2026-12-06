import assert from "node:assert/strict";
import test from "node:test";
import { MAX_BYTES, refusal, toBlob, toPicture } from "./pictures.ts";

const png = (size = 10) => ({ type: "image/png", size });

test("a message takes a few images of the kinds that agents take", () => {
  assert.equal(refusal([png(), { type: "image/webp", size: MAX_BYTES }], 0), null);
  assert.equal(refusal([png(), { type: "image/svg+xml", size: 10 }], 0), "imageType");
  assert.equal(refusal([{ type: "", size: 10 }], 0), "imageType");
  assert.equal(refusal([png(MAX_BYTES + 1)], 0), "imageTooLarge");
  assert.equal(refusal([png(), png()], 6), null);
  assert.equal(refusal([png(), png()], 7), "tooManyImages");
});

test("an image goes to Touge and comes back the same", async () => {
  // Longer than one piece, with every byte value.
  const bytes = Uint8Array.from({ length: 70000 }, (_, i) => i % 256);
  const picture = await toPicture(new Blob([bytes], { type: "image/png" }));
  assert.equal(picture.mime, "image/png");
  assert.equal(picture.data, Buffer.from(bytes).toString("base64"));
  const back = toBlob(picture);
  assert.equal(back.type, "image/png");
  assert.deepEqual(new Uint8Array(await back.arrayBuffer()), bytes);
});
