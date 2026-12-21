// ============================================================
// services/audioResolver.js — On-Device Audio Stream Resolver
//
// Queries YouTube Music's Innertube API directly from the phone's
// residential IP, using the structured Songs filter and scoring
// candidates on title, artist(s), duration, and variant keywords
// so we download the exact track instead of a same-name cover or
// random video.
// ============================================================

const VISIONOS_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15';

const IOS_UA =
  'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)';

const SONGS_FILTER = 'EgWKAQIIAWoMEA4QChADEAQQCRAF';
const VIDEO_ID_PATTERN = /^[a-zA-Z0-9_-]{11}$/;
const DURATION_PATTERN = /^\d{1,2}:\d{2}(:\d{2})?$/;
const KIND_LABELS = new Set(['Song', 'Video', 'Episode', 'Podcast', 'Audio']);

const VARIANT_WORDS = [
  'remix',
  'live',
  'cover',
  'karaoke',
  'instrumental',
  'acapella',
  'a cappella',
  'sped up',
  'slowed',
  'reverb',
  'nightcore',
  '8d',
  'extended',
  'acoustic',
  'demo',
  'version',
  'edit',
  'mix',
  'bass boosted',
  'lyrics',
];

function parseDurationToSeconds(text) {
  if (!text || !DURATION_PATTERN.test(text)) return null;
  const parts = text.split(':').map(Number);
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return null;
}

function getPageType(run) {
  return run?.navigationEndpoint?.browseEndpoint?.browseEndpointContextSupportedConfigs
    ?.browseEndpointContextMusicConfig?.pageType;
}

function parseResults(data) {
  const renderers = [];
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (node.musicResponsiveListItemRenderer) {
      renderers.push(node.musicResponsiveListItemRenderer);
      return; // stop descending once a renderer is found
    }
    if (Array.isArray(node)) {
      for (const el of node) walk(el);
    } else {
      for (const key in node) walk(node[key]);
    }
  };
  walk(data);

  const items = [];
  for (const it of renderers) {
    const cols = (it.flexColumns || []).map(
      (c) => c.musicResponsiveListItemFlexColumnRenderer?.text?.runs || []
    );
    const titleRuns = cols[0] || [];
    const metaRuns = cols[1] || [];

    const title = titleRuns.map((r) => r.text).join('').trim();
    const watchEndpoint = titleRuns[0]?.navigationEndpoint?.watchEndpoint;
    const videoId = it.playlistItemData?.videoId || watchEndpoint?.videoId;
    if (!videoId || !VIDEO_ID_PATTERN.test(videoId)) continue;

    const musicVideoType =
      watchEndpoint?.watchEndpointMusicSupportedConfigs?.watchEndpointMusicConfig
        ?.musicVideoType || null;

    const artists = [];
    let album = null;
    let durationSec = null;
    let kind = null;

    for (let i = 0; i < metaRuns.length; i++) {
      const r = metaRuns[i];
      const text = (r.text || '').trim();
      if (!text) continue;
      const pageType = getPageType(r);

      if (i === 0 && KIND_LABELS.has(text)) {
        kind = text;
        continue;
      }
      if (pageType === 'MUSIC_PAGE_TYPE_ARTIST') {
        artists.push(text);
        continue;
      }
      if (pageType === 'MUSIC_PAGE_TYPE_ALBUM' && !album) {
        album = text;
        continue;
      }
      if (durationSec == null) {
        const parsed = parseDurationToSeconds(text);
        if (parsed != null) durationSec = parsed;
      }
    }

    // Fallback when no artist pageType runs exist
    if (artists.length === 0 && metaRuns.length > 0) {
      const joined = metaRuns.map((r) => r.text).join('');
      const segments = joined
        .split(' • ')
        .map((s) => s.trim())
        .filter(
          (s) =>
            s &&
            !KIND_LABELS.has(s) &&
            !DURATION_PATTERN.test(s) &&
            !/views$/i.test(s)
        );
      if (segments.length > 0) {
        for (const name of segments[0].split(/,\s*|\s*&\s*/)) {
          const clean = name.trim();
          if (clean) artists.push(clean);
        }
      }
    }

    items.push({ videoId, title, artists, album, durationSec, musicVideoType, kind });
  }

  return items;
}

/**
 * Step 1: Query YouTube Music Innertube Search API and return structured items
 * plus a session `visitorData` token.
 */
async function ytmSearch(query, params) {
  const res = await fetch('https://music.youtube.com/youtubei/v1/search?prettyPrint=false', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': VISIONOS_UA,
    },
    body: JSON.stringify({
      context: {
        client: {
          clientName: 'WEB_REMIX',
          clientVersion: '1.20250101.01.00',
          hl: 'en',
          gl: 'US',
        },
      },
      query,
      ...(params ? { params } : {}),
    }),
  });

  if (!res.ok) {
    throw new Error(`YouTube search returned HTTP ${res.status}`);
  }

  const data = await res.json();
  const visitorData = data?.responseContext?.visitorData || undefined;
  return { items: parseResults(data), visitorData };
}

// ============================================================
// Normalization & Matching / Scoring
// ============================================================

function norm(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s*\((?:feat\.?|ft\.?|with)\b[^)]*\)/g, ' ')
    .replace(/\s*\[(?:feat\.?|ft\.?|with)\b[^\]]*\]/g, ' ')
    .replace(/\s*-\s*(?:\d{4}\s+)?remaster(?:ed)?\b.*$/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokens(s) {
  return new Set(norm(s).split(' ').filter(Boolean));
}

function jaccard(a, b) {
  const ta = tokens(a);
  const tb = tokens(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let inter = 0;
  for (const t of ta) {
    if (tb.has(t)) inter++;
  }
  const union = ta.size + tb.size - inter;
  return union > 0 ? inter / union : 0;
}

function hasPhrase(normalizedText, phrase) {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|\\s)${escaped}(?:\\s|$)`).test(normalizedText);
}

function variantPenalty(candTitle, wantTitle) {
  const candNorm = norm(candTitle);
  const wantNorm = norm(wantTitle);
  for (const word of VARIANT_WORDS) {
    if (hasPhrase(candNorm, word) && !hasPhrase(wantNorm, word)) {
      return -40;
    }
  }
  return 0;
}

function scoreCandidate(c, want) {
  let score = 0;

  // Title score
  const candTitleNorm = norm(c.title);
  const wantTitleNorm = norm(want.title);
  if (candTitleNorm && wantTitleNorm) {
    if (candTitleNorm === wantTitleNorm) {
      score += 40;
    } else if (candTitleNorm.includes(wantTitleNorm) || wantTitleNorm.includes(candTitleNorm)) {
      score += 25;
    } else if (jaccard(c.title, want.title) >= 0.6) {
      score += 15;
    }
  }
  score += variantPenalty(c.title, want.title);

  // Artist score (skipped when Spotify artist list is empty, e.g. oEmbed fallback)
  let overlap = 0;
  if (want.artists.length > 0) {
    const candArtistsNorm = (c.artists || []).map(norm).filter(Boolean);
    let matched = 0;
    for (const a of want.artists) {
      const hit = candArtistsNorm.some((b) => b === a || b.includes(a) || a.includes(b));
      if (hit) matched++;
    }
    overlap = matched / want.artists.length;
    score += 30 * overlap;
    if (overlap === 0) score -= 40;
  }

  // Duration score
  let durationDiff = null;
  if (c.durationSec != null && want.durationSec != null) {
    durationDiff = Math.abs(c.durationSec - want.durationSec);
    if (durationDiff <= 2) score += 30;
    else if (durationDiff <= 5) score += 20;
    else if (durationDiff <= 10) score += 5;
    else if (durationDiff <= 20) score -= 20;
    else score -= 60;
  }

  if (c.musicVideoType === 'MUSIC_VIDEO_TYPE_ATV') {
    score += 5;
  }

  return { score, overlap, durationDiff };
}

function isExactEnough(c, s, want) {
  if (s.score < 60) return false;
  if (want.artists.length > 0 && s.overlap <= 0) return false;
  if (s.durationDiff != null) {
    const maxDiff = c.musicVideoType === 'MUSIC_VIDEO_TYPE_OMV' ? 5 : 10;
    if (s.durationDiff > maxDiff) return false;
  }
  return true;
}

/**
 * Step 2: Request the direct `.m4a` (`itag=140`) stream URL from YouTube's
 * Innertube `/player` endpoint using VISIONOS (primary) and IOS (fallback).
 */
async function fetchDirectM4aStream(videoId, visitorData, targetDurationMs, toleranceSec = 25) {
  const clients = [
    {
      name: 'VISIONOS',
      clientId: '101',
      clientVersion: '0.1',
      ua: VISIONOS_UA,
      contextClient: {
        clientName: 'VISIONOS',
        clientVersion: '0.1',
        deviceMake: 'Apple',
        deviceModel: 'RealityDevice14,1',
        osName: 'visionOS',
        osVersion: '1.3.21O771',
        hl: 'en',
        timeZone: 'UTC',
        utcOffsetMinutes: 0,
      },
    },
    {
      name: 'IOS',
      clientId: '5',
      clientVersion: '20.10.4',
      ua: IOS_UA,
      contextClient: {
        clientName: 'IOS',
        clientVersion: '20.10.4',
        deviceMake: 'Apple',
        deviceModel: 'iPhone16,2',
        osName: 'iPhone',
        osVersion: '18.3.2.22D82',
        hl: 'en',
        timeZone: 'UTC',
        utcOffsetMinutes: 0,
        ...(visitorData ? { visitorData } : {}),
      },
    },
  ];

  let lastError = null;

  for (const c of clients) {
    try {
      const res = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': c.ua,
          'X-YouTube-Client-Name': c.clientId,
          'X-YouTube-Client-Version': c.clientVersion,
          Origin: 'https://www.youtube.com',
          ...(visitorData ? { 'X-Goog-Visitor-Id': visitorData } : {}),
        },
        body: JSON.stringify({
          context: { client: c.contextClient },
          videoId,
          contentCheckOk: true,
          racyCheckOk: true,
        }),
      });

      if (!res.ok) continue;

      const data = await res.json();
      if (data?.playabilityStatus?.status !== 'OK') {
        lastError = new Error(
          data?.playabilityStatus?.reason || `Playability: ${data?.playabilityStatus?.status}`
        );
        continue;
      }

      // Check duration if targetDurationMs was provided
      const lengthSeconds = Number(data?.videoDetails?.lengthSeconds || 0);
      if (targetDurationMs && lengthSeconds > 0) {
        const targetSec = Math.round(targetDurationMs / 1000);
        if (Math.abs(lengthSeconds - targetSec) > toleranceSec) {
          return { durationMismatch: true, lengthSeconds };
        }
      }

      const formats = data?.streamingData?.adaptiveFormats || [];
      const m4aFormat =
        formats.find((f) => f.itag === 140 && f.url) ||
        formats.find((f) => f.mimeType?.includes('audio/mp4') && f.url) ||
        formats.find((f) => f.mimeType?.startsWith('audio/') && f.url);

      if (m4aFormat?.url) {
        return {
          streamUrl: m4aFormat.url,
          contentLength: Number(m4aFormat.contentLength) || null,
          mimeType: m4aFormat.mimeType || 'audio/mp4',
          userAgent: c.ua,
          videoId,
          videoTitle: data?.videoDetails?.title || null,
          videoAuthor: data?.videoDetails?.author || null,
          durationMs: lengthSeconds ? lengthSeconds * 1000 : targetDurationMs,
        };
      }
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError || new Error('Could not resolve direct .m4a stream URL.');
}

/**
 * Resolve a direct `.m4a` audio stream URL on-device for the given Spotify track.
 * With `strict: true` (default), throws an Error with `code: 'NO_EXACT_MATCH'`
 * if no official YouTube Music track matches title, artist(s), and duration.
 */
export async function resolveAudioStreamOnDevice(track, { strict = true } = {}) {
  const artistNames = track.artists?.length
    ? track.artists.map((a) => String(a || '').trim()).filter(Boolean)
    : String(track.artist || '')
        .split(/,\s*|\s*&\s*/)
        .map((a) => a.trim())
        .filter(Boolean);

  const want = {
    title: track.title || '',
    artists: artistNames.map(norm).filter(Boolean),
    durationSec: track.durationMs ? Math.round(track.durationMs / 1000) : null,
  };

  const queries = [
    { q: [track.title, artistNames.join(' ')].filter(Boolean).join(' '), params: SONGS_FILTER, filterOfficial: false },
    { q: [artistNames.join(', '), track.title].filter(Boolean).join(' - '), params: SONGS_FILTER, filterOfficial: false },
    { q: [artistNames.join(' '), track.title].filter(Boolean).join(' '), params: undefined, filterOfficial: true },
  ];

  const byId = new Map();
  let visitorData;
  let lastSearchError = null;
  let passing = [];

  for (const { q, params, filterOfficial } of queries) {
    if (!q.trim()) continue;
    try {
      const res = await ytmSearch(q, params);
      if (!visitorData && res.visitorData) visitorData = res.visitorData;

      for (const item of res.items) {
        if (
          filterOfficial &&
          item.musicVideoType !== 'MUSIC_VIDEO_TYPE_ATV' &&
          item.musicVideoType !== 'MUSIC_VIDEO_TYPE_OMV'
        ) {
          continue;
        }
        if (byId.has(item.videoId)) continue;
        const scoring = scoreCandidate(item, want);
        byId.set(item.videoId, { ...item, ...scoring });
      }

      passing = [...byId.values()]
        .filter((c) => isExactEnough(c, c, want))
        .sort((a, b) => b.score - a.score);

      if (passing.length > 0) break;
    } catch (err) {
      lastSearchError = err;
    }
  }

  if (passing.length === 0 && byId.size === 0 && lastSearchError) {
    throw lastSearchError;
  }

  if (passing.length > 0) {
    let lastError = null;
    for (const c of passing) {
      try {
        const tol = c.musicVideoType === 'MUSIC_VIDEO_TYPE_OMV' ? 5 : 10;
        const result = await fetchDirectM4aStream(c.videoId, visitorData, track.durationMs, tol);
        if (!result.durationMismatch && result.streamUrl) {
          return {
            ...result,
            match: {
              exact: true,
              videoId: c.videoId,
              title: c.title,
              artists: c.artists,
              durationSec: c.durationSec,
              score: c.score,
            },
          };
        }
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError || new Error('No playable .m4a stream found for this track.');
  }

  if (strict) {
    const artistText = artistNames.length ? ` by ${artistNames.join(', ')}` : '';
    const err = new Error(
      `Couldn't find an exact match on YouTube Music for "${track.title}"${artistText}.`
    );
    err.code = 'NO_EXACT_MATCH';
    throw err;
  }

  // Non-strict mode: try the top-scored candidate overall (unchecked duration)
  const ranked = [...byId.values()].sort((a, b) => b.score - a.score);
  const top = ranked[0];
  if (!top) {
    throw new Error(`No YouTube Music results found for "${track.title}".`);
  }
  const fallback = await fetchDirectM4aStream(top.videoId, visitorData, null);
  if (fallback?.streamUrl) {
    return {
      ...fallback,
      match: {
        exact: false,
        videoId: top.videoId,
        title: top.title,
        artists: top.artists,
        durationSec: top.durationSec,
        score: top.score,
      },
    };
  }

  throw new Error('No playable .m4a stream found for this track.');
}
