import {
  Suspense,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useRef
} from "react";
import { useLocation, useParams } from "@tanstack/react-router";

import {
  type DocParams,
  docNavGroups,
  docSections,
  getDocSectionMeta,
  normalizeSection
} from "./doc/docData";
import { DocPager, MobileSectionPill, SidebarSectionLink } from "./doc/DocParts";
import { DocSearch } from "./doc/DocSearch";
import { DocToc, MobileDocToc } from "./doc/DocToc";
import { getDocSectionComponent } from "./doc/sectionLoaders";

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

export function DocPage() {
  const params = useParams({ strict: false }) as DocParams;
  const hash = useLocation({ select: (loc) => loc.hash ?? "" });
  const section = normalizeSection(params.section);
  // Defer switching the article body if a section chunk is not yet cached so
  // React keeps the current section visible rather than flashing an empty
  // Suspense fallback and collapsing the page height.
  const deferredSection = useDeferredValue(section);
  const meta = getDocSectionMeta(deferredSection);
  const ActiveSection = getDocSectionComponent(deferredSection);
  const mobileNavRef = useRef<HTMLElement>(null);
  const articleRef = useRef<HTMLElement>(null);

  // Center the active section pill before paint so the mobile horizontal nav
  // strip does not paint at the wrong scroll offset and visibly jump.
  useIsomorphicLayoutEffect(() => {
    const nav = mobileNavRef.current;
    if (!nav || nav.scrollWidth <= nav.clientWidth) {
      return;
    }
    const active = nav.querySelector<HTMLElement>('[data-doc-active="true"]');
    if (!active) {
      return;
    }
    const navRect = nav.getBoundingClientRect();
    const activeRect = active.getBoundingClientRect();
    const delta = activeRect.left - navRect.left - (navRect.width - activeRect.width) / 2;
    nav.scrollLeft = Math.max(0, nav.scrollLeft + delta);
  }, [section]);

  // Cross-page hash links (e.g. /doc/agents#mcp) can complete navigation before
  // a deferred/Suspense doc section mounts its heading element. Scroll once the
  // target section is active and the anchor exists in the DOM.
  useEffect(() => {
    if (typeof document === "undefined" || deferredSection !== section) {
      return;
    }
    const rawHash = hash.replace(/^#/, "");
    if (!rawHash) {
      return;
    }
    let targetId = rawHash;
    try {
      targetId = decodeURIComponent(rawHash);
    } catch {
      // Fall back to raw hash when malformed percent-encoding is present.
    }
    const scrollToTarget = (): boolean => {
      const target = document.getElementById(targetId);
      if (!target) {
        return false;
      }
      if (typeof target.scrollIntoView === "function") {
        target.scrollIntoView({ behavior: "auto", block: "start" });
      }
      return true;
    };
    if (scrollToTarget()) {
      return;
    }
    const container = articleRef.current;
    if (!container || typeof MutationObserver === "undefined") {
      return;
    }
    const observer = new MutationObserver(() => {
      if (scrollToTarget()) {
        observer.disconnect();
      }
    });
    observer.observe(container, { childList: true, subtree: true });
    const timeoutId = window.setTimeout(() => observer.disconnect(), 3000);
    return () => {
      window.clearTimeout(timeoutId);
      observer.disconnect();
    };
  }, [deferredSection, hash, section]);

  return (
    <section className="mx-auto grid w-full max-w-[92rem] grid-cols-1 gap-8 lg:grid-cols-[14.5rem_minmax(0,1fr)] xl:grid-cols-[14.5rem_minmax(0,1fr)_13.5rem] xl:gap-10">
      <aside className="min-w-0 lg:sticky lg:top-6 lg:self-start lg:max-h-[calc(100dvh-3rem)] lg:overflow-y-auto lg:pr-2">
        <DocSearch />
        <nav
          aria-label="Documentation sections"
          className="-mx-2 flex flex-nowrap gap-2 overflow-x-auto px-2 pb-1 lg:hidden"
          ref={mobileNavRef}
        >
          {docSections.map((item) => (
            <MobileSectionPill active={section === item.id} key={item.id} section={item} />
          ))}
        </nav>

        <nav aria-label="Documentation sidebar" className="hidden space-y-6 lg:block">
          {docNavGroups.map((group) => (
            <div key={group.id}>
              <p className="text-[0.8125rem] font-semibold text-zinc-950 dark:text-zinc-100">
                {group.title}
              </p>
              <ul className="mt-2 space-y-0.5 border-l border-slate-200 dark:border-zinc-800">
                {group.sections.map((item) => (
                  <li key={item.id}>
                    <SidebarSectionLink active={section === item.id} section={item} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </aside>

      <article className="min-w-0 w-full max-w-3xl" ref={articleRef}>
        <MobileDocToc items={meta.toc} />
        <Suspense
          fallback={
            <div aria-hidden="true" className="min-h-64 animate-pulse space-y-4 py-2">
              <div className="h-7 w-56 rounded bg-slate-200/80 dark:bg-zinc-800" />
              <div className="h-4 w-full max-w-xl rounded bg-slate-200/60 dark:bg-zinc-800/70" />
              <div className="h-4 w-5/6 max-w-lg rounded bg-slate-200/60 dark:bg-zinc-800/70" />
              <div className="mt-6 h-28 w-full rounded-lg bg-slate-100 dark:bg-zinc-900" />
            </div>
          }
        >
          <ActiveSection />
        </Suspense>
        <DocPager section={deferredSection} />
      </article>

      <DocToc containerRef={articleRef} items={meta.toc} sectionKey={deferredSection} />
    </section>
  );
}
