import path from "node:path";
import { build } from "esbuild";
import { getPrecacheManifest } from "./precache-manifest";

const OUTPUT_DIR = ".output/public";
const SW_SRC = "src/sw.ts";
const SW_FILENAME = "sw.js";

function isIgnored(url: string) {
  return (
    url === SW_FILENAME ||
    /^workbox-[^/]*\.js$/.test(url) ||
    // E2E fault control: leave the reader route chunks out of the
    // precache so the production offline tests exercise the deploy-skew
    // path, where the controlling worker's manifest predates the chunk
    // and only the runtime script cache can serve it.
    (process.env.SERIAL_E2E_FAULT_CONTROLS === "1" &&
      url.startsWith("assets/_app.read"))
  );
}

async function generateServiceWorker() {
  console.log("Building service worker...");

  const { entries, size, oversizedUrls } = getPrecacheManifest({
    directory: OUTPUT_DIR,
    isIgnored,
  });

  await build({
    entryPoints: [SW_SRC],
    outfile: path.join(OUTPUT_DIR, SW_FILENAME),
    bundle: true,
    format: "esm",
    minify: true,
    sourcemap: false,
    target: "es2022",
    define: { "self.__WB_MANIFEST": JSON.stringify(entries) },
  });

  oversizedUrls.forEach((url) => {
    console.warn(`Not precached, file is too large: ${url}`);
  });

  console.log(
    `Service worker generated: ${entries.length} files precached (${(size / 1024).toFixed(1)} KB)`,
  );
}

generateServiceWorker().catch((err) => {
  console.error("Error generating service worker:", err);
  process.exit(1);
});
