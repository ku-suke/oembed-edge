import {
  findProvider,
  buildEndpointUrl,
  buildFallbackResponse,
  ExtractedMetadata,
  OEmbedResponse,
} from "./utils";

export interface Env {}

const USER_AGENT =
  "Mozilla/5.0 (compatible; IframelyLite/1.0; +https://github.com/example/oembed-edge)";

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    // Handle CORS preflight
    if (request.method === "OPTIONS") {
      return new Response(null, {
        headers: corsHeaders(),
      });
    }

    // Only handle GET requests to /oembed
    if (request.method !== "GET" || url.pathname !== "/oembed") {
      return new Response("Not Found", { status: 404 });
    }

    const targetUrl = url.searchParams.get("url");
    if (!targetUrl) {
      return jsonResponse({ error: "Missing 'url' parameter" }, 400);
    }

    // Validate URL
    try {
      new URL(targetUrl);
    } catch {
      return jsonResponse({ error: "Invalid URL" }, 400);
    }

    try {
      const result = await resolveOEmbed(targetUrl);
      return jsonResponse(result, 200);
    } catch (error) {
      console.error("Error resolving oEmbed:", error);
      return jsonResponse(
        { error: error instanceof Error ? error.message : "Internal error" },
        500
      );
    }
  },
};

/**
 * Main oEmbed resolution logic
 */
async function resolveOEmbed(targetUrl: string): Promise<OEmbedResponse> {
  // Step 1: Try static provider discovery
  const providerMatch = findProvider(targetUrl);

  if (providerMatch) {
    console.log(`Matched provider: ${providerMatch.provider.name}`);
    const endpointUrl = buildEndpointUrl(
      providerMatch.provider,
      providerMatch.match,
      targetUrl
    );

    console.log(`Fetching oEmbed from: ${endpointUrl}`);
    const response = await fetch(endpointUrl, {
      headers: { "User-Agent": USER_AGENT },
    });

    if (response.ok) {
      const data = await response.json();
      return data as OEmbedResponse;
    }

    console.log(`Provider endpoint returned ${response.status}, falling back to generic`);
  }

  // Step 2: Generic fallback - fetch and parse HTML
  console.log(`Using generic fallback for: ${targetUrl}`);
  return await genericFallback(targetUrl);
}

/**
 * Generic fallback: fetch HTML and extract metadata
 */
async function genericFallback(targetUrl: string): Promise<OEmbedResponse> {
  const response = await fetch(targetUrl, {
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "text/html,application/xhtml+xml",
    },
    redirect: "follow",
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch URL: ${response.status}`);
  }

  const contentType = response.headers.get("content-type") || "";
  if (!contentType.includes("text/html")) {
    // Non-HTML content, return basic link response
    return {
      type: "link",
      version: "1.0",
      title: targetUrl,
      provider_name: new URL(targetUrl).hostname,
      width: null,
      height: null,
    };
  }

  // Use HTMLRewriter to extract metadata
  const metadata = await extractMetadata(response);

  // If we found an oEmbed discovery URL, fetch it
  if (metadata.oembedUrl) {
    console.log(`Found oEmbed discovery URL: ${metadata.oembedUrl}`);
    try {
      const oembedResponse = await fetch(metadata.oembedUrl, {
        headers: { "User-Agent": USER_AGENT },
      });

      if (oembedResponse.ok) {
        return (await oembedResponse.json()) as OEmbedResponse;
      }
    } catch (error) {
      console.error("Failed to fetch discovered oEmbed:", error);
    }
  }

  // Build response from extracted metadata
  return buildFallbackResponse(metadata, targetUrl);
}

/**
 * Extract metadata from HTML using HTMLRewriter
 */
async function extractMetadata(response: Response): Promise<ExtractedMetadata> {
  const metadata: ExtractedMetadata = {};

  const rewriter = new HTMLRewriter()
    .on("title", new TitleHandler(metadata))
    .on("meta", new MetaHandler(metadata))
    .on("link", new LinkHandler(metadata));

  // Process the response through HTMLRewriter
  const transformed = rewriter.transform(response);
  await transformed.text(); // Consume the response to trigger handlers

  return metadata;
}

/**
 * Handler for <title> elements
 */
class TitleHandler {
  private chunks: string[] = [];

  constructor(private metadata: ExtractedMetadata) {}

  text(text: Text) {
    this.chunks.push(text.text);
    if (text.lastInTextNode) {
      this.metadata.title = this.chunks.join("").trim();
      this.chunks = [];
    }
  }
}

/**
 * Handler for <meta> elements
 */
class MetaHandler {
  constructor(private metadata: ExtractedMetadata) {}

  element(element: Element) {
    const property = element.getAttribute("property");
    const name = element.getAttribute("name");
    const content = element.getAttribute("content");

    if (!content) return;

    const key = property || name;
    if (!key) return;

    switch (key.toLowerCase()) {
      // Open Graph
      case "og:title":
        this.metadata.ogTitle = content;
        break;
      case "og:description":
        this.metadata.ogDescription = content;
        break;
      case "og:image":
        this.metadata.ogImage = content;
        break;
      case "og:video":
      case "og:video:url":
        this.metadata.ogVideo = content;
        break;
      case "og:type":
        this.metadata.ogType = content;
        break;
      case "og:site_name":
        this.metadata.ogSiteName = content;
        break;

      // Twitter Cards
      case "twitter:title":
        this.metadata.twitterTitle = content;
        break;
      case "twitter:description":
        this.metadata.twitterDescription = content;
        break;
      case "twitter:image":
      case "twitter:image:src":
        this.metadata.twitterImage = content;
        break;
      case "twitter:card":
        this.metadata.twitterCard = content;
        break;

      // Basic meta
      case "description":
        this.metadata.description = content;
        break;
      case "author":
        this.metadata.authorName = content;
        break;
    }
  }
}

/**
 * Handler for <link> elements (oEmbed discovery)
 */
class LinkHandler {
  constructor(private metadata: ExtractedMetadata) {}

  element(element: Element) {
    const rel = element.getAttribute("rel");
    const type = element.getAttribute("type");
    const href = element.getAttribute("href");

    if (
      rel === "alternate" &&
      type === "application/json+oembed" &&
      href
    ) {
      this.metadata.oembedUrl = href;
    }
  }
}

/**
 * Create JSON response with CORS headers
 */
function jsonResponse(data: unknown, status: number): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...corsHeaders(),
    },
  });
}

/**
 * CORS headers
 */
function corsHeaders(): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Requested-With",
  };
}
