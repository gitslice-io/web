import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import { MarkdownViewer } from "../../components/source/MarkdownViewer";
import { cn } from "../../lib/cn";

// Tightens the shared compact prose for a description that sits directly under
// the title: no extra box padding, shallower list indents, lighter inline code
// (prose's default 600 weight made bold bullets full of identifiers hard to
// read), and no leading margin so the text lines up with the title.
const DESCRIPTION_PROSE_CLASS = cn(
  "text-sm leading-6 text-slate-700 dark:text-zinc-300",
  "[&_.prose>:first-child]:mt-0 [&_.prose>:last-child]:mb-0",
  "[&_p]:my-2 [&_ul]:my-2 [&_ol]:my-2 [&_ul]:pl-5 [&_ol]:pl-5 [&_li]:my-1 [&_li]:pl-0.5",
  "[&_h1]:mt-4 [&_h2]:mt-4 [&_h3]:mt-3 [&_h1]:text-base [&_h2]:text-[15px] [&_h3]:text-sm",
  "[&_:not(pre)>code]:rounded [&_:not(pre)>code]:bg-slate-100 dark:[&_:not(pre)>code]:bg-zinc-800/80",
  "[&_:not(pre)>code]:px-1 [&_:not(pre)>code]:py-px [&_:not(pre)>code]:text-[0.85em] [&_:not(pre)>code]:font-normal"
);

// The changeset's Markdown description, shown right under the title and
// clamped to a few lines with a fade, so the diff stays near the top of the
// page; "Show more" reveals the rest in place.
export function ChangesetDescription({ source }: { source: string }) {
  const contentId = useId();
  const boxRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  // The toggle's viewport offset just before "Show less", so collapsing can
  // keep it under the reader's finger instead of leaving them deep in the diff.
  const collapseAnchor = useRef<number | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflowing, setOverflowing] = useState(false);

  useLayoutEffect(() => {
    const before = collapseAnchor.current;
    collapseAnchor.current = null;
    const toggle = toggleRef.current;
    if (expanded || before === null || !toggle) return;
    const delta = toggle.getBoundingClientRect().top - before;
    if (delta !== 0) scrollContainerOf(toggle).scrollBy({ top: delta, behavior: "instant" });
    toggle.focus({ preventScroll: true });
  }, [expanded]);

  useEffect(() => {
    setExpanded(false);
  }, [source]);

  useEffect(() => {
    const box = boxRef.current;
    // While expanded the box is unclamped, so keep the last measurement.
    if (!box || expanded) return;
    const measure = () => setOverflowing(box.scrollHeight > box.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    // The Markdown renders asynchronously, so watch the content's height too.
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    if (box.firstElementChild) observer.observe(box.firstElementChild);
    return () => observer.disconnect();
  }, [expanded, source]);

  const clamped = !expanded;
  return (
    <div className="mt-3 max-w-3xl">
      <div
        className={cn(
          DESCRIPTION_PROSE_CLASS,
          clamped && "max-h-[9.5rem] overflow-hidden lg:max-h-[18rem]",
          clamped &&
            overflowing &&
            "[mask-image:linear-gradient(to_bottom,black_55%,transparent)]"
        )}
        id={contentId}
        ref={boxRef}
      >
        <MarkdownViewer source={source} wrapperClassName="" />
      </div>
      {overflowing ? (
        <button
          aria-controls={contentId}
          aria-expanded={expanded}
          className="mt-1 inline-flex items-center gap-1 rounded text-xs font-medium text-slate-600 underline-offset-2 transition hover:text-zinc-950 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:text-zinc-400 dark:hover:text-zinc-50"
          onClick={() => {
            if (expanded && toggleRef.current) {
              collapseAnchor.current = toggleRef.current.getBoundingClientRect().top;
            }
            setExpanded((value) => !value);
          }}
          ref={toggleRef}
          type="button"
        >
          {expanded ? "Show less" : "Show more"}
          <span
            aria-hidden="true"
            className={cn("text-[10px] leading-none transition-transform", expanded && "rotate-180")}
          >
            ▾
          </span>
        </button>
      ) : null}
    </div>
  );
}

// The nearest ancestor that scrolls vertically, or the window.
function scrollContainerOf(element: HTMLElement): Pick<Window, "scrollBy"> {
  for (let node = element.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if ((overflowY === "auto" || overflowY === "scroll") && node.scrollHeight > node.clientHeight) {
      return node;
    }
  }
  return window;
}
