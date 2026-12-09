const { createHash, randomBytes } = require('node:crypto');
const { Readable } = require('node:stream');

function isConfigured() {
  return Boolean(process.env.NAVIDROME_URL && process.env.NAVIDROME_USERNAME && process.env.NAVIDROME_PASSWORD);
}

async function request(endpoint, params, signal) {
  const { NAVIDROME_URL, NAVIDROME_USERNAME, NAVIDROME_PASSWORD } = process.env;
  const base = NAVIDROME_URL.replace(/\/+$/, '');
  const url = new URL(`${base}/rest/${endpoint}.view`);
  const salt = randomBytes(12).toString('hex');
  const token = createHash('md5').update(NAVIDROME_PASSWORD + salt).digest('hex');
  url.search = new URLSearchParams({
    u: NAVIDROME_USERNAME,
    t: token,
    s: salt,
    v: '1.16.1',
    c: 'DiscordBot',
    f: 'json',
    ...params,
  });

  const response = await fetch(url, { signal, redirect: 'error' });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`Navidrome ${endpoint} returned HTTP ${response.status}.`);
  }
  return response;
}

async function searchTracks(query, { limit, offset = 0, signal } = {}) {
  const timeout = AbortSignal.timeout(5000);
  const response = await request('search3', {
    query,
    songCount: String(limit),
    songOffset: String(offset),
    albumCount: '0',
    artistCount: '0',
  }, signal ? AbortSignal.any([signal, timeout]) : timeout);
  const result = (await response.json())['subsonic-response'];
  if (result?.status !== 'ok') {
    throw new Error('Navidrome rejected the search. Check the bot account and library access.');
  }
  return result.searchResult3?.song ?? [];
}

async function findTrack(query, signal) {
  const [track] = await searchTracks(query, { limit: 1, signal });
  return track;
}

async function getTrack(id) {
  const response = await request('getSong', { id }, AbortSignal.timeout(5000));
  const result = (await response.json())['subsonic-response'];
  if (result?.status === 'ok') return result.song;
  if (result?.error?.code === 70) return undefined;
  throw new Error('Navidrome rejected the song lookup.');
}

async function randomTracks(signal) {
  const response = await request('getRandomSongs', { size: '10' },
    AbortSignal.any([signal, AbortSignal.timeout(5000)]));
  const result = (await response.json())['subsonic-response'];
  if (result?.status !== 'ok') throw new Error('Navidrome rejected the random song request.');
  return result.randomSongs?.song ?? [];
}

async function openTrack(id, signal) {
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), 5000);
  try {
    const response = await request('stream', { id, format: 'raw' }, AbortSignal.any([signal, timeout.signal]));
    const type = response.headers.get('content-type')?.split(';', 1)[0];
    if (!response.body || /(?:json|xml|html)/i.test(type ?? '')) {
      await response.body?.cancel();
      throw new Error('Navidrome did not return an audio stream.');
    }
    return Readable.fromWeb(response.body);
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { isConfigured, searchTracks, findTrack, getTrack, randomTracks, openTrack };
