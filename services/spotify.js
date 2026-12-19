// ============================================================
// services/spotify.js — On-Device Spotify Metadata Extractor
//
// Resolves { id, title, artist, artists, durationMs, coverUrl }
// directly from the phone or browser.
//
// How it works:
//   1. Native Mobile (iOS / Android): Fetches Spotify's embed page
//      (https://open.spotify.com/embed/track/<id>) directly from the
//      phone and parses the __NEXT_DATA__ JSON for full metadata.
//   2. Web Browser / Fallback: Calls Spotify's official CORS-enabled
//      oEmbed API (https://open.spotify.com/oembed?url=...) or falls
//      back to tify-api if needed.
// ============================================================

import { Platform } from 'react-native';

const TRACK_ID_PATTERN = /track[/:]([A-Za-z0-9]{22})/;
const REF_PATTERN = /(track|album|playlist)[/:]([A-Za-z0-9]{22})/;
const BARE_ID_PATTERN = /^[A-Za-z0-9]{22}$/;
const SHORT_LINK_PATTERN = /^https?:\/\/(spotify\.link|spoti\.fi)\//i;
const REF_IN_BODY_PATTERN =
  /open\.spotify\.com\/(?:intl-[a-z]+\/)?(track|album|playlist)\/([A-Za-z0-9]{22})/;

const MOBILE_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36';

const bareIdCache = new Map();

export function isBareSpotifyId(input) {
  return typeof input === 'string' && BARE_ID_PATTERN.test(input.trim());
}

/**
 * Probe a bare 22-character Spotify ID against track → album → playlist
 * endpoints to figure out what entity type it refers to.
 */
export async function probeBareSpotifyId(id) {
  if (!isBareSpotifyId(id)) return null;
  const cleanId = id.trim();
  if (bareIdCache.has(cleanId)) return bareIdCache.get(cleanId);

  const types = ['track', 'album', 'playlist'];
  for (const type of types) {
    try {
      if (Platform.OS !== 'web') {
        const res = await fetch(`https://open.spotify.com/embed/${type}/${cleanId}`, {
          headers: { 'User-Agent': MOBILE_UA, 'Accept-Language': 'en-US,en;q=0.9' },
        });
        if (!res.ok) continue;
        const html = await res.text();
        const match = html.match(
          /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/
        );
        if (!match) continue;
        const entity = JSON.parse(match[1])?.props?.pageProps?.state?.data?.entity;
        if (entity?.name || entity?.title) {
          const ref = { type, id: cleanId };
          bareIdCache.set(cleanId, ref);
          return ref;
        }
      } else {
        const entityUrl = `https://open.spotify.com/${type}/${cleanId}`;
        const res = await fetch(
          `https://open.spotify.com/oembed?url=${encodeURIComponent(entityUrl)}`
        );
        if (!res.ok) continue;
        const data = await res.json();
        if (data?.title) {
          const ref = { type, id: cleanId };
          bareIdCache.set(cleanId, ref);
          return ref;
        }
      }
    } catch {
      // Try next type
    }
  }

  bareIdCache.set(cleanId, null);
  return null;
}

/**
 * Extract the 22-character Spotify track ID from any track URL or URI.
 */
export async function extractTrackId(input) {
  if (!input || typeof input !== 'string') return null;
  const url = input.trim();

  const direct = url.match(TRACK_ID_PATTERN);
  if (direct) return direct[1];

  if (isBareSpotifyId(url)) return url;

  // Expand short links (spotify.link / spoti.fi) on native devices
  if (Platform.OS !== 'web' && /^https?:\/\/(spotify\.link|spoti\.fi)\//i.test(url)) {
    try {
      const res = await fetch(url, { redirect: 'follow' });
      const fromUrl = res.url?.match(TRACK_ID_PATTERN);
      if (fromUrl) return fromUrl[1];
      const html = await res.text();
      const fromBody = html.match(/open\.spotify\.com\/track\/([A-Za-z0-9]{22})/);
      if (fromBody) return fromBody[1];
    } catch {
      // Fall through
    }
  }

  return null;
}

/**
 * Identify what a Spotify link points to: { type: 'track' | 'album' | 'playlist', id }.
 * Expands short links (spotify.link / spoti.fi) on native devices.
 */
export async function extractSpotifyRef(input) {
  if (!input || typeof input !== 'string') return null;
  const url = input.trim();

  const direct = url.match(REF_PATTERN);
  if (direct) return { type: direct[1], id: direct[2] };

  if (Platform.OS !== 'web' && SHORT_LINK_PATTERN.test(url)) {
    try {
      const res = await fetch(url, { redirect: 'follow' });
      const fromUrl = res.url?.match(REF_PATTERN);
      if (fromUrl) return { type: fromUrl[1], id: fromUrl[2] };
      const html = await res.text();
      const fromBody = html.match(REF_IN_BODY_PATTERN);
      if (fromBody) return { type: fromBody[1], id: fromBody[2] };
    } catch {
      // Fall through
    }
  }

  if (isBareSpotifyId(url)) {
    return probeBareSpotifyId(url);
  }

  return null;
}

function pickBiggestImage(images) {
  return (images || []).reduce(
    (best, img) => (!best || (img.maxWidth || 0) > (best.maxWidth || 0) ? img : best),
    null
  );
}

/**
 * Resolve an album or playlist into its list of tracks (native only).
 * Spotify's public embed only exposes the first ~50-100 tracks of big playlists.
 * Returns { type, id, name, owner, coverUrl, tracks: [{ id, title, artist, durationMs }] }.
 */
export async function resolveSpotifyCollection(type, id) {
  if (Platform.OS === 'web') {
    throw new Error('Album and playlist downloads are only available in the mobile app.');
  }

  const res = await fetch(`https://open.spotify.com/embed/${type}/${id}`, {
    headers: { 'User-Agent': MOBILE_UA, 'Accept-Language': 'en-US,en;q=0.9' },
  });
  if (!res.ok) throw new Error(`Spotify ${type} lookup returned HTTP ${res.status}`);

  const html = await res.text();
  const match = html.match(
    /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/
  );
  if (!match) throw new Error(`Could not read this ${type} from Spotify.`);

  const entity = JSON.parse(match[1])?.props?.pageProps?.state?.data?.entity;
  const list = entity?.trackList;
  if (!Array.isArray(list) || !list.length) {
    throw new Error(`This ${type} has no downloadable tracks (is it private?).`);
  }

  const tracks = list
    .map((t) => ({
      id: String(t.uri || '').split(':')[2],
      title: t.title,
      artist: t.subtitle || '',
      durationMs: t.duration || null,
    }))
    .filter((t) => t.id && t.title);

  const cover =
    entity.coverArt?.sources?.[0]?.url ||
    pickBiggestImage(entity.visualIdentity?.image)?.url ||
    null;

  return {
    type,
    id,
    name: entity.name || entity.title || (type === 'album' ? 'Album' : 'Playlist'),
    owner: entity.subtitle || '',
    coverUrl: cover,
    tracks,
  };
}

/**
 * Parse Spotify's public embed page HTML (__NEXT_DATA__) on native devices.
 * Returns { id, title, artist, artists, durationMs, coverUrl }.
 */
async function fetchFromEmbedPage(trackId) {
  const res = await fetch(`https://open.spotify.com/embed/track/${trackId}`, {
    headers: {
      'User-Agent': MOBILE_UA,
      'Accept-Language': 'en-US,en;q=0.9',
    },
  });

  if (!res.ok) throw new Error(`Spotify embed returned HTTP ${res.status}`);

  const html = await res.text();
  const match = html.match(
    /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/
  );
  if (!match) throw new Error('No __NEXT_DATA__ found on embed page');

  const entity = JSON.parse(match[1])?.props?.pageProps?.state?.data?.entity;
  const title = entity?.name || entity?.title;
  if (!title) throw new Error('Track title missing in embed JSON');

  const artists = (entity.artists || []).map((a) => a.name).filter(Boolean);
  const biggestImage = pickBiggestImage(entity.visualIdentity?.image);

  return {
    id: trackId,
    title,
    artists,
    artist: artists.join(', '),
    durationMs: entity.duration || null,
    coverUrl: biggestImage?.url || null,
  };
}

/**
 * Fetch from Spotify's public oEmbed endpoint (works in both Web browsers
 * with CORS and on Mobile).
 */
async function fetchFromOembed(trackId) {
  const trackUrl = `https://open.spotify.com/track/${trackId}`;
  const res = await fetch(
    `https://open.spotify.com/oembed?url=${encodeURIComponent(trackUrl)}`
  );
  if (!res.ok) throw new Error(`Spotify oEmbed returned HTTP ${res.status}`);

  const data = await res.json();
  if (!data.title) throw new Error('No title in oEmbed response');

  return {
    id: trackId,
    title: data.title,
    artists: [],
    artist: '',
    durationMs: null,
    coverUrl: data.thumbnail_url || null,
  };
}

/**
 * Resolve Spotify metadata directly on-device.
 * On native mobile, uses the rich embed page first (title + artist + duration + cover)
 * and falls back to oEmbed. On web, uses CORS-friendly oEmbed first.
 */
export async function resolveSpotifyTrackOnDevice(spotifyUrl) {
  const trackId = await extractTrackId(spotifyUrl);
  if (!trackId) {
    throw new Error(
      'That does not look like a Spotify track link.'
    );
  }

  if (Platform.OS !== 'web') {
    try {
      return await fetchFromEmbedPage(trackId);
    } catch {
      return await fetchFromOembed(trackId);
    }
  }

  // In a web browser, open.spotify.com/oembed allows CORS (*) natively!
  return await fetchFromOembed(trackId);
}
