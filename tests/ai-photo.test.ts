import { afterEach, describe, expect, it, vi } from "vitest";

const env: Record<string, unknown> = {};
vi.mock("server-only", () => ({}));
vi.mock("@opennextjs/cloudflare", () => ({ getCloudflareContext: () => ({ env }) }));

import { makePhoto, photoPrompt } from "@/lib/ai-photo";

const dish = { name: "Dhal Fry", about: "Takes 3 hours", photoIdea: "Yellow dhal in a bowl" };
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1]);
const images = (bytes: Buffer) => ({
  input: () => ({
    transform: () => ({ output: async () => ({ response: () => new Response(new Uint8Array(bytes)) }) }),
  }),
});

describe("photos made with AI", () => {
  afterEach(() => {
    delete env.AI;
    delete env.IMAGES;
  });

  it("asks for the idea, else for what the menu says", () => {
    expect(photoPrompt(dish)).toMatch(/^Yellow dhal in a bowl\. Realistic photo/);
    expect(photoPrompt({ ...dish, photoIdea: "" })).toMatch(/^Dhal Fry, with Takes 3 hours\. /);
  });

  it("sends a form with its boundary, and gives back a small JPEG", async () => {
    let sent: FormData | undefined;
    env.AI = {
      run: async (_: string, { multipart }: { multipart: { body: BodyInit; contentType: string } }) => {
        const headers = { "content-type": multipart.contentType };
        sent = await new Response(multipart.body, { headers }).formData();
        return { image: Buffer.from("large").toString("base64") };
      },
    };
    env.IMAGES = images(jpeg);
    expect(await makePhoto(dish)).toEqual(jpeg);
    expect([sent?.get("prompt"), sent?.get("width")]).toEqual([photoPrompt(dish), "1024"]);
  });

  it("fails when there is no AI, no photo, or no JPEG", async () => {
    await expect(makePhoto(dish)).rejects.toThrow();
    env.AI = { run: async () => ({}) };
    env.IMAGES = images(jpeg);
    await expect(makePhoto(dish)).rejects.toThrow();
    env.AI = { run: async () => ({ image: "AAAA" }) };
    env.IMAGES = images(Buffer.from("png"));
    await expect(makePhoto(dish)).rejects.toThrow();
  });
});
