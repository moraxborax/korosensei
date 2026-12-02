import type { YouTubeSearchResult } from "@/lib/agent/tools";

interface YouTubeApiSearchItem {
  id?: { videoId?: string };
  snippet?: {
    title?: string;
    channelTitle?: string;
    description?: string;
    thumbnails?: {
      medium?: { url?: string };
      high?: { url?: string };
      default?: { url?: string };
    };
  };
}

interface YouTubeApiVideoItem {
  id?: string;
  contentDetails?: {
    duration?: string;
  };
}

function formatIsoDuration(iso?: string): string | undefined {
  if (!iso) return undefined;
  const match = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!match) return undefined;
  const hours = Number(match[1] ?? 0);
  const mins = Number(match[2] ?? 0);
  const secs = Number(match[3] ?? 0);
  const paddedSecs = String(secs).padStart(2, "0");
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, "0")}:${paddedSecs}`;
  }
  return `${mins}:${paddedSecs}`;
}

async function searchViaYouTubeDataApi(
  query: string,
  maxResults: number,
  duration: "any" | "short" | "medium",
  apiKey: string,
): Promise<YouTubeSearchResult[]> {
  const params = new URLSearchParams({
    part: "snippet",
    type: "video",
    videoEmbeddable: "true",
    safeSearch: "moderate",
    q: query,
    maxResults: String(maxResults),
    key: apiKey,
  });

  if (duration === "short" || duration === "medium") {
    params.set("videoDuration", duration);
  }

  const res = await fetch(
    `https://www.googleapis.com/youtube/v3/search?${params.toString()}`,
    { next: { revalidate: 300 } },
  );
  if (!res.ok) {
    throw new Error(`YouTube Data API error (${res.status})`);
  }

  const data = (await res.json()) as { items?: YouTubeApiSearchItem[] };
  const items = data.items ?? [];
  const videoIds = items
    .map((item) => item.id?.videoId)
    .filter((id): id is string => Boolean(id));

  const durations = new Map<string, string>();
  if (videoIds.length > 0) {
    const detailsParams = new URLSearchParams({
      part: "contentDetails",
      id: videoIds.join(","),
      key: apiKey,
    });
    const detailsRes = await fetch(
      `https://www.googleapis.com/youtube/v3/videos?${detailsParams.toString()}`,
    );
    if (detailsRes.ok) {
      const detailsData = (await detailsRes.json()) as {
        items?: YouTubeApiVideoItem[];
      };
      for (const item of detailsData.items ?? []) {
        if (item.id) {
          const formatted = formatIsoDuration(item.contentDetails?.duration);
          if (formatted) durations.set(item.id, formatted);
        }
      }
    }
  }

  return items
    .map((item): YouTubeSearchResult | null => {
      const videoId = item.id?.videoId;
      if (!videoId) return null;
      return {
        videoId,
        title: item.snippet?.title ?? "Untitled Video",
        channel: item.snippet?.channelTitle ?? "",
        description: item.snippet?.description ?? "",
        duration: durations.get(videoId),
        url: `https://www.youtube.com/watch?v=${videoId}`,
        thumbnailUrl:
          item.snippet?.thumbnails?.high?.url ??
          item.snippet?.thumbnails?.medium?.url ??
          `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        source: "youtube-data-api",
      };
    })
    .filter((item): item is YouTubeSearchResult => item !== null);
}

interface InitialDataVideoRenderer {
  videoId?: string;
  title?: { runs?: Array<{ text?: string }>; simpleText?: string };
  ownerText?: { runs?: Array<{ text?: string }> };
  longBylineText?: { runs?: Array<{ text?: string }> };
  lengthText?: { simpleText?: string };
  detailedMetadataSnippets?: Array<{
    snippetText?: { runs?: Array<{ text?: string }> };
  }>;
}

function collectVideoRenderers(
  node: unknown,
  out: InitialDataVideoRenderer[],
): void {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const child of node) collectVideoRenderers(child, out);
    return;
  }
  const obj = node as Record<string, unknown>;
  if (obj.videoRenderer && typeof obj.videoRenderer === "object") {
    out.push(obj.videoRenderer as InitialDataVideoRenderer);
  }
  for (const value of Object.values(obj)) {
    collectVideoRenderers(value, out);
  }
}

async function verifyViaOEmbed(videoId: string): Promise<{
  title?: string;
  author_name?: string;
} | null> {
  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(
      `https://www.youtube.com/watch?v=${videoId}`,
    )}&format=json`;
    const res = await fetch(oembedUrl, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return null;
    return (await res.json()) as { title?: string; author_name?: string };
  } catch {
    return null;
  }
}

async function searchViaYouTubeWebFallback(
  query: string,
  maxResults: number,
): Promise<YouTubeSearchResult[]> {
  const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(
    query,
  )}`;

  const res = await fetch(searchUrl, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
      "Accept-Language": "en-US,en;q=0.9",
    },
    signal: AbortSignal.timeout(8000),
  });

  if (!res.ok) {
    throw new Error(`YouTube fallback search failed (${res.status})`);
  }

  const html = await res.text();
  const markerMatch = html.match(/var ytInitialData = (\{[\s\S]+?\});<\/script>/);

  const candidates: Array<{
    videoId: string;
    title: string;
    channel: string;
    description: string;
    duration?: string;
  }> = [];
  const seen = new Set<string>();

  if (markerMatch?.[1]) {
    try {
      const parsed = JSON.parse(markerMatch[1]) as unknown;
      const renderers: InitialDataVideoRenderer[] = [];
      collectVideoRenderers(parsed, renderers);

      for (const r of renderers) {
        if (!r.videoId || seen.has(r.videoId)) continue;
        seen.add(r.videoId);
        const title =
          r.title?.runs?.map((t) => t.text ?? "").join("") ||
          r.title?.simpleText ||
          "";
        const channel =
          r.ownerText?.runs?.[0]?.text ||
          r.longBylineText?.runs?.[0]?.text ||
          "";
        const description =
          r.detailedMetadataSnippets?.[0]?.snippetText?.runs
            ?.map((t) => t.text ?? "")
            .join("") ?? "";
        candidates.push({
          videoId: r.videoId,
          title,
          channel,
          description,
          duration: r.lengthText?.simpleText,
        });
        if (candidates.length >= maxResults * 2) break;
      }
    } catch {
      // Fall through to regex extraction if ytInitialData structure changes.
    }
  }

  if (candidates.length === 0) {
    const idMatches = html.matchAll(/"videoId":"([a-zA-Z0-9_-]{11})"/g);
    for (const m of idMatches) {
      const videoId = m[1];
      if (!videoId || seen.has(videoId)) continue;
      seen.add(videoId);
      candidates.push({
        videoId,
        title: "",
        channel: "",
        description: "",
      });
      if (candidates.length >= maxResults * 2) break;
    }
  }

  const topCandidates = candidates.slice(0, maxResults);
  const verified = await Promise.all(
    topCandidates.map(async (candidate): Promise<YouTubeSearchResult | null> => {
      const oembed = await verifyViaOEmbed(candidate.videoId);
      if (!oembed) return null;
      return {
        videoId: candidate.videoId,
        title: candidate.title || oembed.title || "YouTube Video",
        channel: candidate.channel || oembed.author_name || "",
        description: candidate.description,
        duration: candidate.duration,
        url: `https://www.youtube.com/watch?v=${candidate.videoId}`,
        thumbnailUrl: `https://i.ytimg.com/vi/${candidate.videoId}/hqdefault.jpg`,
        source: "youtube-web-oembed",
      };
    }),
  );

  return verified.filter((v): v is YouTubeSearchResult => v !== null);
}

export async function searchYouTubeVideos(params: {
  query: string;
  maxResults?: number;
  duration?: "any" | "short" | "medium";
}): Promise<{
  results: YouTubeSearchResult[];
  note?: string;
}> {
  const maxResults = Math.min(Math.max(params.maxResults ?? 5, 1), 8);
  const duration = params.duration ?? "any";
  const apiKey = process.env.YOUTUBE_API_KEY?.trim();

  if (apiKey) {
    try {
      const results = await searchViaYouTubeDataApi(
        params.query,
        maxResults,
        duration,
        apiKey,
      );
      if (results.length > 0) {
        return { results };
      }
    } catch (err) {
      console.warn("YouTube Data API search failed, using fallback:", err);
    }
  }

  try {
    const results = await searchViaYouTubeWebFallback(params.query, maxResults);
    return {
      results,
      note: apiKey
        ? undefined
        : "Retrieved via server-side YouTube search + oEmbed verification (set YOUTUBE_API_KEY for richer filtering).",
    };
  } catch (err) {
    return {
      results: [],
      note:
        err instanceof Error
          ? `YouTube search unavailable: ${err.message}`
          : "YouTube search unavailable.",
    };
  }
}
