export {
  DEFAULT_HIDDEN_PAUSE_MS,
  DEFAULT_INVALIDATION_DEBOUNCE_MS,
  DEFAULT_RECONNECT_BASE_MS,
  DEFAULT_RECONNECT_JITTER_RATIO,
  DEFAULT_RECONNECT_MAX_MS,
  DEFAULT_SCOPE_DEBOUNCE_MS,
  isWatchScopeEmpty,
  LIVE_EVENTS_FALLBACK_POLL_MS,
  MAX_WATCH_ACCOUNT_RUNNERS,
  MAX_WATCH_EXPLICIT_TARGETS,
  MAX_WATCH_LOG_RUN_IDS,
  MAX_WATCH_SLICE_REFS,
  mergeWatchScopes,
  normalizeWatchScope,
  serializeWatchScope,
  type LiveEventsClient,
  type NormalizedSliceRef,
  type NormalizedWatchScope,
  type RunLogEvent,
  type RunLogListener,
  type WatchScope
} from "./liveEvents/scope";
export {
  patchAutomationRunCache,
  patchCheckRunCache,
  patchNotificationCache,
  patchRunLogCache,
  patchRunnerCache
} from "./liveEvents/cachePatchers";
export { LiveEventsManager, type LiveEventsManagerOptions } from "./liveEvents/manager";
