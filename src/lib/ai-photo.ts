import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { isJpeg, LARGEST_PHOTO } from "./housekeeping";
import type { MenuItem } from "./orders";

type Ai = {
  run(
    model: string,
    input: { multipart: { body: ReadableStream<Uint8Array> | null; contentType: string } },
  ): Promise<{ image?: string }>;
  run(
    model: string,
    input: { messages: { role: "system" | "user"; content: string }[]; max_tokens: number },
  ): Promise<{ response?: string; choices?: { message?: { content?: string | null } }[] }>;
};
type Images = {
  input(image: ReadableStream<Uint8Array>): {
    transform(options: { width: number }): {
      output(options: {
        format: "image/jpeg";
        quality: number;
      }): Promise<{ response(): Response }>;
    };
  };
};

declare global {
  interface CloudflareEnv {
    /** Cloudflare's own AI models. The names are set in wrangler.jsonc. */
    AI?: Ai;
    IMAGES?: Images;
  }
}

/** Each photo takes about 104 of the 10,000 "neurons" that Cloudflare gives away each day. */
const MODEL = "@cf/black-forest-labs/flux-2-klein-4b";

/** The same for every photo, so that the menu looks like one set. */
const STYLE =
  "Realistic photo for a restaurant menu. It is centred, whole and in sharp focus, seen from slightly above, on a pale stone table in soft daylight, with a plain, blurred background. No people, no hands, no text, no labels, no logos.";

type Item = Pick<MenuItem, "name" | "about" | "photoIdea">;

/** What we ask for. Without an idea it is what the menu says. */
export const photoPrompt = ({ name, about, photoIdea }: Item) =>
  `${photoIdea || [name, about].filter(Boolean).join(", with ")}. ${STYLE}`;

/** Makes a photo of a dish or drink with Cloudflare's AI, in the size that staff's own photos have. */
export async function makePhoto(item: Item): Promise<Buffer> {
  const { AI, IMAGES } = getCloudflareContext().env;
  if (!AI || !IMAGES) throw new Error("There is no AI here");
  const form = new FormData();
  form.append("prompt", photoPrompt(item));
  form.append("width", "1024");
  form.append("height", "768");
  // Only this way does the form get its boundary.
  const sent = new Response(form);
  const { image } = await AI.run(MODEL, {
    multipart: { body: sent.body, contentType: sent.headers.get("content-type")! },
  });
  if (!image) throw new Error("The AI sent no photo");
  const large = new Response(Buffer.from(image, "base64")).body!;
  const small = await IMAGES.input(large)
    .transform({ width: 640 })
    .output({ format: "image/jpeg", quality: 80 });
  const jpeg = Buffer.from(await small.response().arrayBuffer());
  if (!isJpeg(jpeg) || jpeg.length > LARGEST_PHOTO) throw new Error("The photo can't be used");
  return jpeg;
}
