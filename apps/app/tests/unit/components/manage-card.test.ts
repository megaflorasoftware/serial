import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import {
  ManageCard,
  ManageCardBadges,
} from "~/components/feed/manage/ManageCard";

function containsNestedButton(markup: string) {
  const buttonTags = markup.matchAll(/<\/?button\b[^>]*>/g);
  let openButtonCount = 0;

  for (const match of buttonTags) {
    const tag = match[0];
    if (tag.startsWith("</")) {
      openButtonCount -= 1;
      continue;
    }
    if (openButtonCount > 0) return true;
    openButtonCount += 1;
  }

  return false;
}

function renderCard(selected: boolean) {
  return renderToStaticMarkup(
    createElement(ManageCard, {
      title: "News",
      selectionLabel: "Select view News",
      selected,
      action: createElement("button", { type: "button" }, "Edit News"),
      onSelect: () => undefined,
    }),
  );
}

describe("ManageCard", () => {
  test("keeps the selection and action buttons as siblings", () => {
    expect(containsNestedButton(renderCard(false))).toBe(false);
  });

  test("exposes the selected state on the selection button", () => {
    expect(renderCard(false)).toContain(
      'aria-label="Select view News" aria-pressed="false"',
    );
    expect(renderCard(true)).toContain(
      'aria-label="Select view News" aria-pressed="true"',
    );
  });
});

describe("ManageCardBadges", () => {
  const renderBadges = (names: string[], limit?: number) =>
    renderToStaticMarkup(
      createElement(ManageCardBadges, {
        label: "Feeds",
        names,
        variant: "secondary",
        limit,
      }),
    );

  test("omits the labelled line when there is nothing to list", () => {
    expect(renderBadges([])).toBe("");
  });

  test("lists every name when no limit is given", () => {
    const markup = renderBadges(["Alpha", "Beta", "Gamma"]);

    expect(markup).toContain("Feeds");
    expect(markup).toContain("Gamma");
    expect(markup).not.toContain("more");
  });

  test("collapses names past the limit into a count", () => {
    const markup = renderBadges(["Alpha", "Beta", "Gamma"], 2);

    expect(markup).toContain("Beta");
    expect(markup).not.toContain("Gamma");
    expect(markup).toContain("+1 more");
  });
});
