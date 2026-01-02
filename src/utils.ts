import { providers, Provider } from "./generated-providers";

export interface MatchResult {
  provider: Provider;
  match: RegExpMatchArray;
}

/**
 * Normalize URL for matching (remove protocol)
 */
export function normalizeUrl(url: string): string {
  return url.replace(/^https?:\/\//, "");
}

/**
 * Find matching provider for a given URL
 */
export function findProvider(url: string): MatchResult | null {
  const normalizedUrl = normalizeUrl(url);

  for (const provider of providers) {
    for (const template of provider.templates) {
      const match = normalizedUrl.match(template);
      if (match) {
        return { provider, match };
      }
    }
  }

  return null;
}

/**
 * Build oEmbed endpoint URL from provider and match
 */
export function buildEndpointUrl(
  provider: Provider,
  match: RegExpMatchArray,
  originalUrl: string
): string {
  let endpoint = provider.endpoint;
  let targetUrl = originalUrl;

  // If provider has a url template, build the target URL
  if (provider.url) {
    targetUrl = buildTargetUrl(provider.url, match);
  }

  // Replace placeholders in endpoint
  endpoint = endpoint.replace(/\{format\}/g, "json");
  endpoint = endpoint.replace(/\{url\}/g, encodeURIComponent(targetUrl));

  // Replace numbered placeholders {1}, {2}, etc.
  for (let i = 1; i < match.length; i++) {
    endpoint = endpoint.replace(new RegExp(`\\{${i}\\}`, "g"), match[i] || "");
  }

  // If endpoint doesn't have url parameter, append it
  if (!endpoint.includes("url=") && !endpoint.includes("{url}")) {
    const separator = endpoint.includes("?") ? "&" : "?";
    endpoint += `${separator}url=${encodeURIComponent(targetUrl)}&format=json`;
  }

  return endpoint;
}

/**
 * Build target URL from provider's url template
 */
function buildTargetUrl(urlTemplate: string, match: RegExpMatchArray): string {
  let result = urlTemplate;

  // Replace numbered placeholders {1}, {2}, etc.
  for (let i = 1; i < match.length; i++) {
    result = result.replace(new RegExp(`\\{${i}\\}`, "g"), match[i] || "");
  }

  return result;
}

/**
 * oEmbed response type
 */
export interface OEmbedResponse {
  type: "link" | "photo" | "video" | "rich";
  version: string;
  title?: string;
  author_name?: string;
  author_url?: string;
  provider_name?: string;
  provider_url?: string;
  thumbnail_url?: string;
  thumbnail_width?: number;
  thumbnail_height?: number;
  width?: number | null;
  height?: number | null;
  html?: string;
  url?: string;
  description?: string;
}

/**
 * Metadata extracted from HTML
 */
export interface ExtractedMetadata {
  title?: string;
  description?: string;
  ogTitle?: string;
  ogDescription?: string;
  ogImage?: string;
  ogVideo?: string;
  ogType?: string;
  ogSiteName?: string;
  twitterTitle?: string;
  twitterDescription?: string;
  twitterImage?: string;
  twitterCard?: string;
  oembedUrl?: string;
  authorName?: string;
}

/**
 * Build oEmbed-compatible response from extracted metadata
 */
export function buildFallbackResponse(
  metadata: ExtractedMetadata,
  url: string
): OEmbedResponse {
  const hostname = new URL(url).hostname.replace(/^www\./, "");

  return {
    type: metadata.ogVideo ? "video" : "link",
    version: "1.0",
    title: metadata.ogTitle || metadata.twitterTitle || metadata.title || "",
    author_name: metadata.authorName || undefined,
    provider_name: metadata.ogSiteName || hostname,
    provider_url: new URL(url).origin,
    thumbnail_url: metadata.ogImage || metadata.twitterImage || undefined,
    width: null,
    height: null,
    description:
      metadata.ogDescription ||
      metadata.twitterDescription ||
      metadata.description ||
      undefined,
  };
}
