"use client";

import { getScrollContainer } from "~/lib/scroll";

/**
 * Marks a block root that is one navigation stop whatever its markup: cards,
 * posts, callouts, notices, frames, video embeds. Text blocks rely on their
 * tag instead. Rendered as a plain attribute: `data-article-block=""`.
 */
export const ARTICLE_BLOCK_ATTRIBUTE = "data-article-block";

/**
 * Marks the child of a block root that takes keyboard focus when the block is
 * selected: a scroller that is not the root itself, so the arrow keys scroll
 * it straight away. A block without one takes focus itself.
 */
export const ARTICLE_BLOCK_FOCUS_ATTRIBUTE = "data-article-block-focus";

export function getArticleBlockFocusTarget(element: HTMLElement) {
  return (
    element.querySelector<HTMLElement>(
      `:scope > [${ARTICLE_BLOCK_FOCUS_ATTRIBUTE}]`,
    ) ?? element
  );
}

/** Every block lands with its top edge one-sixth down the viewport. */
export const ARTICLE_BLOCK_SCROLL = {
  viewportPosition: 1 / 6,
} as const;

export function getArticleBlockTargetScrollTop(
  element: HTMLElement,
  container: HTMLElement = getScrollContainer(),
) {
  const containerRect = container.getBoundingClientRect();
  const elementRect = element.getBoundingClientRect();

  return (
    container.scrollTop +
    (elementRect.top - containerRect.top) -
    containerRect.height * ARTICLE_BLOCK_SCROLL.viewportPosition
  );
}

export function scrollArticleBlockToTarget(
  element: HTMLElement,
  behavior: ScrollBehavior,
  container: HTMLElement = getScrollContainer(),
) {
  container.scrollTo({
    top: getArticleBlockTargetScrollTop(element, container),
    behavior,
  });
}

export function setArticleRestorationVisibility(
  element: HTMLElement,
  visible: boolean,
) {
  element.style.visibility = visible ? "" : "hidden";
}
