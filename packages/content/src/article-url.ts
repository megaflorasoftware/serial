/** The URL older readers stored in place of a hash route. */
export function articleRouteBase(url: string) {
  const hash = url.indexOf("#");
  if (hash < 0 || !(url.startsWith("#/", hash) || url.startsWith("#!/", hash)))
    return undefined;
  return url.slice(0, hash);
}

/** A section belongs to the page, but a hash route identifies its own article. */
export function canonicalArticleUrl(url: URL) {
  if (articleRouteBase(url.href) === undefined) url.hash = "";
  return url.href;
}
