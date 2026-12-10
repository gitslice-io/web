// What a shared slice link shows: the page title and the Open Graph and
// Twitter card tags link previews read (Slack, X, Discord, LinkedIn...).
// Crawlers do not run scripts, so these are in the server-rendered <head>.

export {
  DEFAULT_OG_IMAGE_ALT,
  DEFAULT_OG_IMAGE_PATH,
  SITE_DESCRIPTION,
  SITE_TITLE,
  defaultOgImageUrl,
  defaultSocialImageMeta,
  shortHash
} from "./socialMeta/shared";

export { accountHead, homeHead, staticPageHead } from "./socialMeta/pages";

export {
  changesetHead,
  changesetPageTitle,
  readerHead,
  sliceHead,
  type ChangesetSocial,
  type ReaderSocial,
  type SliceSocial
} from "./socialMeta/entities";

export { blogListHead, blogPostHead, type BlogPostSocial } from "./socialMeta/blog";
