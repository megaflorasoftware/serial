import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const PRECACHED_EXTENSIONS = new Set([
  ".js",
  ".css",
  ".html",
  ".ico",
  ".png",
  ".svg",
  ".woff",
  ".woff2",
  ".webp",
  ".jpg",
  ".jpeg",
  ".gif",
]);
const MAX_PRECACHED_BYTES = 5 * 1024 * 1024;

function listFiles(directory: string) {
  return fs
    .readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      path
        .relative(directory, path.join(entry.parentPath, entry.name))
        .split(path.sep)
        .join("/"),
    );
}

function isPrecachable(url: string) {
  const isHidden = url.split("/").some((segment) => segment.startsWith("."));
  return !isHidden && PRECACHED_EXTENSIONS.has(path.extname(url));
}

/**
 * List the built files the service worker precaches. Each revision is the MD5
 * of the file's content and becomes part of its precache key, so installed
 * workers only download the files that changed between builds.
 */
export function getPrecacheManifest({
  directory,
  isIgnored,
}: {
  directory: string;
  isIgnored: (url: string) => boolean;
}) {
  const files = listFiles(directory)
    .filter((url) => isPrecachable(url) && !isIgnored(url))
    .sort()
    .map((url) => ({
      url,
      content: fs.readFileSync(path.join(directory, url)),
    }));
  const precached = files.filter(
    ({ content }) => content.byteLength <= MAX_PRECACHED_BYTES,
  );

  if (precached.length === 0) {
    throw new Error(`No files to precache in ${directory}`);
  }

  return {
    entries: precached.map(({ url, content }) => ({
      url,
      revision: createHash("md5").update(content).digest("hex"),
    })),
    size: precached.reduce(
      (total, { content }) => total + content.byteLength,
      0,
    ),
    oversizedUrls: files
      .filter(({ content }) => content.byteLength > MAX_PRECACHED_BYTES)
      .map(({ url }) => url),
  };
}
