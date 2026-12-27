import { lazy, type ComponentType } from "react";

import type { DocSection } from "./docData";

// Per-section dynamic imports so each doc article stays in its own code-split
// chunk while still supporting eager preloading (from route loaders and
// touch/hover intent) and synchronous rendering once loaded — avoiding a
// <Suspense> fallback flash when switching sections.
const docSectionImporters: Record<DocSection, () => Promise<ComponentType>> = {
  start: () => import("./StartHereDoc").then((m) => m.StartHereDoc),
  concepts: () => import("./ConceptsDoc").then((m) => m.ConceptsDoc),
  agents: () => import("./AgentsDoc").then((m) => m.AgentsDoc),
  events: () => import("./EventsDoc").then((m) => m.EventsDoc),
  lazy: () => import("./LazyWorkspacesDoc").then((m) => m.LazyWorkspacesDoc),
  search: () => import("./SearchDoc").then((m) => m.SearchDoc),
  automations: () => import("./AutomationsDoc").then((m) => m.AutomationsDoc),
  runners: () => import("./RunnersDoc").then((m) => m.RunnersDoc),
  secrets: () => import("./SecretsDoc").then((m) => m.SecretsDoc),
  mirrors: () => import("./MirrorsDoc").then((m) => m.MirrorsDoc),
  "git-users": () => import("./GitUsersDoc").then((m) => m.GitUsersDoc),
  "vs-worktrees": () => import("./VsWorktreesDoc").then((m) => m.VsWorktreesDoc),
  config: () => import("./ConfigReferenceDoc").then((m) => m.ConfigReferenceDoc),
  cli: () => import("./CliReferenceDoc").then((m) => m.CliReferenceDoc)
};

const loadedSections = new Map<DocSection, ComponentType>();
const inflightPreloads = new Map<DocSection, Promise<ComponentType>>();
const lazySections = new Map<DocSection, ComponentType>();

export function preloadDocSection(section: DocSection): Promise<ComponentType> {
  const cached = loadedSections.get(section);
  if (cached) {
    return Promise.resolve(cached);
  }
  const existing = inflightPreloads.get(section);
  if (existing) {
    return existing;
  }
  const promise = docSectionImporters[section]()
    .then((component) => {
      loadedSections.set(section, component);
      return component;
    })
    .finally(() => {
      inflightPreloads.delete(section);
    });
  inflightPreloads.set(section, promise);
  return promise;
}

// Returns the resolved component synchronously once preloaded (so React never
// suspends or flashes a fallback), or a stable React.lazy wrapper on a cold
// direct render (such as unit tests or an un-preloaded SSR path).
export function getDocSectionComponent(section: DocSection): ComponentType {
  const cached = loadedSections.get(section);
  if (cached) {
    return cached;
  }
  let lazyComp = lazySections.get(section);
  if (!lazyComp) {
    lazyComp = lazy(() => preloadDocSection(section).then((component) => ({ default: component })));
    lazySections.set(section, lazyComp);
  }
  return lazyComp;
}

export function isDocSectionLoaded(section: DocSection): boolean {
  return loadedSections.has(section);
}
