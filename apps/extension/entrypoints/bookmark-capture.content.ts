import { extractPageObservation } from "@serial/bookmark-capture/extract";

export default defineContentScript({
  registration: "runtime",
  // `scripting.executeScript` reads the value this script evaluates to. Naming
  // the bundle's global is WXT's supported way to keep that value available.
  globalName: true,
  main() {
    return extractPageObservation(document);
  },
});
