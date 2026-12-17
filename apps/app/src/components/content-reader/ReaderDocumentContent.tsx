"use client";

import { Fragment } from "react";
import type { CSSProperties, ReactNode } from "react";
import type {
  ReaderBlock,
  ReaderDocument,
  ReaderImage,
  ReaderInline,
  ReaderRichText,
} from "@serial/standard-site";
import type { ExternalContentVisibility } from "~/components/content-reader/ExternalContent";
import { ExternalContent } from "~/components/content-reader/ExternalContent";
import { ReaderNotice } from "~/components/content-reader/ReaderNotice";
import { LinkCard, RecordCard } from "~/components/content-reader/RecordCard";
import { SocialPostCard } from "~/components/content-reader/SocialPostCard";
import { ReaderImageCarousel } from "~/components/content-reader/ReaderImageCarousel";
import { ReaderTableRegion } from "~/components/content-reader/ReaderTableRegion";
import {
  ArticleImageLightboxGroup,
  ArticleImageLightboxTrigger,
} from "~/components/feed/read/ArticleImageLightbox";

/**
 * Renders a Reader document with the DOM shapes the reader's navigation,
 * progress, sidebar and lightbox code already read from HTML bodies:
 * paragraphs, headings, blockquotes, figures, list items, `data-lightbox`
 * wrappers, `data-article-video-embed` divs, and footnote links with ids.
 * Every other block root is marked as one navigation stop, so a card or a
 * callout is one block to the keyboard however its markup nests.
 */

export type ReaderDocumentContentProps = {
  document: ReaderDocument;
  /** The document's own page, the target of every block notice. */
  documentUrl: string;
  originActionLabel: string;
  /** Whether External content frames load or show the notice. */
  externalContent: ExternalContentVisibility;
};

type RenderOptions = Omit<ReaderDocumentContentProps, "document">;

function footnoteId(number: number) {
  return `fn-${number}`;
}

function footnoteReferenceId(number: number) {
  return `fnref-${number}`;
}

function marksOf(inline: Extract<ReaderInline, { kind: "text" }>) {
  let node: ReactNode = inline.text;
  const { marks } = inline;
  if (marks.code) node = <code>{node}</code>;
  if (marks.highlight) node = <mark>{node}</mark>;
  if (marks.underline) node = <u>{node}</u>;
  if (marks.strikethrough) node = <del>{node}</del>;
  if (marks.italic) node = <em>{node}</em>;
  if (marks.bold) node = <strong>{node}</strong>;
  if (inline.link) {
    node = (
      <a
        href={inline.link.href}
        target="_blank"
        rel="noopener noreferrer"
        data-record-uri={inline.link.record ?? undefined}
      >
        {node}
      </a>
    );
  }
  return node;
}

function RichText({ content }: { content: ReaderRichText }) {
  return (
    <>
      {content.map((inline, index) =>
        inline.kind === "footnote" ? (
          // Inline runs have no identity and never reorder.
          // react-doctor-disable-next-line react-doctor/no-array-index-as-key
          <sup key={index}>
            <a
              href={`#${footnoteId(inline.number)}`}
              id={footnoteReferenceId(inline.number)}
              role="doc-noteref"
            >
              {inline.number}
            </a>
          </sup>
        ) : (
          // Inline runs have no identity and never reorder.
          // react-doctor-disable-next-line react-doctor/no-array-index-as-key
          <Fragment key={index}>{marksOf(inline)}</Fragment>
        ),
      )}
    </>
  );
}

function alignStyle(block: ReaderBlock): CSSProperties | undefined {
  return block.align ? { textAlign: block.align } : undefined;
}

/** The image's own hints; the frame's ratio is reserved by the lightbox trigger. */
function imageStyle(image: ReaderImage): CSSProperties | undefined {
  const style: CSSProperties = {};
  if (image.aspectRatio)
    style.aspectRatio = `${image.aspectRatio.width} / ${image.aspectRatio.height}`;
  if (image.width) style.maxWidth = `${image.width.value}${image.width.unit}`;
  return Object.keys(style).length ? style : undefined;
}

/** One image of a lightbox group. */
function Picture({
  image,
  index,
  fill = false,
}: {
  image: ReaderImage;
  index: number;
  /** Grid cells size the picture; the image's own hints are not applied. */
  fill?: boolean;
}) {
  return (
    <ArticleImageLightboxTrigger
      index={index}
      style={fill ? undefined : imageStyle(image)}
      fill={fill}
    />
  );
}

/** Wraps a figure's pictures in one lightbox group. */
function Pictures({
  images,
  children,
}: {
  images: ReaderImage[];
  children: ReactNode;
}) {
  return (
    <ArticleImageLightboxGroup
      images={images.map((image) => ({
        src: image.url,
        alt: image.alt,
        aspectRatio: image.aspectRatio,
      }))}
    >
      {children}
    </ArticleImageLightboxGroup>
  );
}

/** A natural grid cell keeps its image's own shape; a fixed ratio comes from the stylesheet. */
function cellStyle(image: ReaderImage): CSSProperties | undefined {
  return image.aspectRatio
    ? {
        aspectRatio: `${image.aspectRatio.width} / ${image.aspectRatio.height}`,
      }
    : undefined;
}

function Blocks({
  blocks,
  options,
}: {
  blocks: ReaderBlock[];
  options: RenderOptions;
}) {
  return (
    <>
      {blocks.map((block, index) => (
        // Blocks of a parsed document have no identity and never reorder.
        // react-doctor-disable-next-line react-doctor/no-array-index-as-key
        <Block key={index} block={block} options={options} />
      ))}
    </>
  );
}

function ListBlock({
  block,
  options,
}: {
  block: Extract<ReaderBlock, { kind: "list" }>;
  options: RenderOptions;
}) {
  const Tag = block.ordered ? "ol" : "ul";
  const task = block.items.some((item) => item.checked !== null);
  return (
    <Tag
      start={
        block.ordered && block.start !== null && block.start !== 1
          ? block.start
          : undefined
      }
      className={task ? "contains-task-list" : undefined}
    >
      {block.items.map((item, index) => (
        <li
          // List items have no identity and never reorder.
          // react-doctor-disable-next-line react-doctor/no-array-index-as-key
          key={index}
          className={item.checked !== null ? "task-list-item" : undefined}
        >
          {item.checked !== null && (
            <input
              type="checkbox"
              aria-label="Task"
              disabled
              checked={item.checked}
              readOnly
            />
          )}{" "}
          <Blocks blocks={item.content} options={options} />
        </li>
      ))}
    </Tag>
  );
}

const TABLE_WIDTH_SAMPLE_LENGTH = 32;

/**
 * The longest line of a cell's text, cut short: the stylesheet sets it
 * invisibly in the cell so a narrow column keeps room for a few words.
 */
function tableWidthSample(content: ReaderBlock[]) {
  const lines = content.flatMap((block) =>
    block.kind === "paragraph"
      ? block.content
          .map((inline) => (inline.kind === "text" ? inline.text : ""))
          .join("")
          .split("\n")
      : [],
  );
  const longest = lines
    .map((line) => line.trim())
    .reduce(
      (sample, line) => (line.length > sample.length ? line : sample),
      "",
    );
  return (
    Array.from(longest).slice(0, TABLE_WIDTH_SAMPLE_LENGTH).join("") ||
    undefined
  );
}

function TableBlock({
  block,
  options,
}: {
  block: Extract<ReaderBlock, { kind: "table" }>;
  options: RenderOptions;
}) {
  return (
    <ReaderTableRegion>
      <table>
        <tbody>
          {block.rows.map((row, rowIndex) => (
            <tr key={rowIndex}>
              {row.map((cell, cellIndex) => {
                const Tag = cell.header ? "th" : "td";
                return (
                  <Tag
                    key={cellIndex}
                    colSpan={cell.colspan ?? undefined}
                    rowSpan={cell.rowspan ?? undefined}
                    data-reader-table-sample={tableWidthSample(cell.content)}
                  >
                    <Blocks blocks={cell.content} options={options} />
                  </Tag>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </ReaderTableRegion>
  );
}

function ImageGroupBlock({
  block,
}: {
  block: Extract<ReaderBlock, { kind: "imageGroup" }>;
}) {
  const { layout } = block;
  const grid = layout.mode === "grid" ? layout : null;
  const picture = (index: number) => (
    <Picture
      // A group's images have no identity and never reorder.
      // react-doctor-disable-next-line react-doctor/no-array-index-as-key
      key={index}
      image={block.images[index]!}
      index={index}
      fill={grid !== null}
    />
  );
  return (
    <figure
      data-reader-figure="group"
      data-reader-align={block.align ?? undefined}
      data-reader-image-group={layout.mode}
      data-reader-grid-ratio={grid?.ratio ?? undefined}
      style={
        grid
          ? ({
              "--reader-grid-columns": grid.columns,
              "--reader-grid-columns-narrow": Math.min(grid.columns, 2),
            } as CSSProperties)
          : undefined
      }
    >
      {block.title && <p data-reader-image-group-title>{block.title}</p>}
      <Pictures images={block.images}>
        {layout.mode === "carousel" ? (
          <ReaderImageCarousel
            count={block.images.length}
            renderSlide={picture}
          />
        ) : (
          <div data-reader-image-group-items>
            {block.images.map((image, index) =>
              grid && !grid.ratio ? (
                // A group's images have no identity and never reorder.
                // react-doctor-disable-next-line react-doctor/no-array-index-as-key
                <div key={index} style={cellStyle(image)}>
                  {picture(index)}
                </div>
              ) : (
                picture(index)
              ),
            )}
          </div>
        )}
      </Pictures>
      {block.caption && (
        <figcaption>
          <RichText content={block.caption} />
        </figcaption>
      )}
    </figure>
  );
}

function Block({
  block,
  options,
}: {
  block: ReaderBlock;
  options: RenderOptions;
}) {
  switch (block.kind) {
    case "paragraph":
      return (
        <p style={alignStyle(block)}>
          <RichText content={block.content} />
        </p>
      );
    case "heading": {
      const Tag = `h${block.level}` as const;
      return (
        <Tag style={alignStyle(block)}>
          <RichText content={block.content} />
        </Tag>
      );
    }
    case "quotation":
      return (
        <blockquote style={alignStyle(block)}>
          <Blocks blocks={block.children} options={options} />
        </blockquote>
      );
    case "callout":
      return (
        <aside
          data-article-block=""
          data-reader-callout
          style={
            block.tint
              ? ({ "--reader-callout-tint": block.tint } as CSSProperties)
              : undefined
          }
        >
          {block.emoji && <span aria-hidden="true">{block.emoji}</span>}
          <p style={alignStyle(block)}>
            <RichText content={block.content} />
          </p>
        </aside>
      );
    case "list":
      return <ListBlock block={block} options={options} />;
    case "code":
      return (
        <pre style={alignStyle(block)}>
          <code
            className={
              block.language
                ? `language-${block.language.replace(/[^\w+#.-]/g, "")}`
                : undefined
            }
          >
            {block.code}
          </code>
        </pre>
      );
    case "math":
      return (
        <pre style={alignStyle(block)}>
          <code className="language-tex">{block.tex}</code>
        </pre>
      );
    case "table":
      return <TableBlock block={block} options={options} />;
    case "divider":
      return <hr />;
    case "break":
      return <br />;
    default:
      return <MediaBlock block={block} options={options} />;
  }
}

function MediaBlock({
  block,
  options,
}: {
  block: ReaderBlock;
  options: RenderOptions;
}) {
  const notice = (kind: Parameters<typeof ReaderNotice>[0]["kind"]) => (
    <ReaderNotice
      kind={kind}
      href={options.documentUrl}
      originActionLabel={options.originActionLabel}
    />
  );
  switch (block.kind) {
    case "image":
      return (
        <figure
          data-reader-figure="image"
          data-reader-align={block.align ?? undefined}
        >
          <Pictures images={[block.image]}>
            <Picture image={block.image} index={0} />
          </Pictures>
          {block.caption && (
            <figcaption>
              <RichText content={block.caption} />
            </figcaption>
          )}
        </figure>
      );
    case "imageGroup":
      return <ImageGroupBlock block={block} />;
    case "linkCard":
      return <LinkCard card={block} align={block.align} />;
    case "recordPreview":
      return <RecordCard card={block.card} />;
    case "socialPost":
      return (
        <SocialPostCard
          post={block.post}
          text={<RichText content={block.post.text} />}
          quote={
            block.post.quote ? (
              <Block block={block.post.quote} options={options} />
            ) : null
          }
        />
      );
    case "embed": {
      // A YouTube page link frames as the video; any other page-only block has nothing to frame.
      const src = block.embedUrl ?? (block.youtube ? block.href : null);
      if (src === null) return notice("externalContent");
      return (
        <ExternalContent
          source={{ kind: "src", src }}
          youtube={block.youtube}
          visibility={options.externalContent}
          noticeHref={options.documentUrl}
          originActionLabel={options.originActionLabel}
          height={block.height}
          aspectRatio={block.aspectRatio}
        />
      );
    }
    case "html":
      return (
        <ExternalContent
          source={{ kind: "html", html: block.html }}
          visibility={options.externalContent}
          noticeHref={options.documentUrl}
          originActionLabel={options.originActionLabel}
          height={block.height}
          aspectRatio={block.aspectRatio}
        />
      );
    case "notice":
      return notice(block.reason);
    default:
      // A kind this client does not know yet: the shape only grows.
      return notice("unsupported");
  }
}

function Footnotes({ document }: { document: ReaderDocument }) {
  if (document.footnotes.length === 0) return null;
  return (
    <section role="doc-endnotes" data-reader-footnotes>
      <ol>
        {document.footnotes.map((footnote) => (
          <li
            key={footnote.number}
            id={footnoteId(footnote.number)}
            role="doc-footnote"
          >
            <RichText content={footnote.content} />{" "}
            <a
              href={`#${footnoteReferenceId(footnote.number)}`}
              role="doc-backlink"
              aria-label={`Back to reference ${footnote.number}`}
            >
              ↩
            </a>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function ReaderDocumentContent({
  document,
  ...options
}: ReaderDocumentContentProps) {
  return (
    <>
      <Blocks blocks={document.blocks} options={options} />
      <Footnotes document={document} />
    </>
  );
}
