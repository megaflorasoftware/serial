import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getPrecacheManifest } from "../../scripts/precache-manifest";

describe("precache manifest", () => {
  let directory: string;

  beforeEach(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), "precache-manifest-"));
  });

  afterEach(() => {
    fs.rmSync(directory, { recursive: true, force: true });
  });

  function writeFile(url: string, content: string | Buffer) {
    const file = path.join(directory, url);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }

  function getManifest() {
    return getPrecacheManifest({
      directory,
      isIgnored: (url) => url === "sw.js",
    });
  }

  it("lists built files by relative URL with a content hash revision", () => {
    writeFile("offline.html", "offline");
    writeFile("assets/app-abc.js", "app");

    expect(getManifest().entries).toEqual([
      {
        url: "assets/app-abc.js",
        revision: createHash("md5").update("app").digest("hex"),
      },
      {
        url: "offline.html",
        revision: createHash("md5").update("offline").digest("hex"),
      },
    ]);
  });

  it("leaves out ignored, hidden and unsupported files", () => {
    writeFile("offline.html", "offline");
    writeFile("sw.js", "worker");
    writeFile("manifest.webmanifest", "{}");
    writeFile(".well-known/page.html", "hidden");

    expect(getManifest().entries.map(({ url }) => url)).toEqual([
      "offline.html",
    ]);
  });

  it("reports files that are too large instead of precaching them", () => {
    writeFile("offline.html", "offline");
    writeFile("large.png", Buffer.alloc(5 * 1024 * 1024 + 1));

    const { entries, oversizedUrls } = getManifest();
    expect(entries.map(({ url }) => url)).toEqual(["offline.html"]);
    expect(oversizedUrls).toEqual(["large.png"]);
  });

  it("fails when there is nothing to precache", () => {
    writeFile("sw.js", "worker");

    expect(getManifest).toThrow("No files to precache");
  });
});
