const express = require('express');
const radio = require('./musicRadio');
const navidrome = require('./navidrome');

module.exports = function musicDashboard(client, dashAuth) {
  const router = express.Router();
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!req.get('x-dashboard-key')) return res.status(403).json({ error: 'Unauthorized' });
    dashAuth(req, res, next);
  });

  router.get('/', (req, res) => res.json(radio.status(client)));

  router.get('/search', async (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!query || query.length > 200) return res.status(400).json({ error: 'Enter a song or artist name.' });
    if (!navidrome.isConfigured()) return res.status(503).json({ error: 'Navidrome is unavailable.' });
    try {
      const tracks = await navidrome.searchTracks(query, { limit: 12 });
      res.json(tracks.map(radio.trackDetails));
    } catch (error) {
      console.error('Dashboard music search failed:', error.message);
      res.status(502).json({ error: 'Could not search Navidrome.' });
    }
  });

  router.post('/queue', async (req, res) => {
    const id = req.body?.id;
    if (typeof id !== 'string' || !id.trim() || id.length > 200) {
      return res.status(400).json({ error: 'Select a track to queue.' });
    }
    if (!radio.status(client).acceptingRequests) {
      return res.status(409).json({ error: 'Join the radio channel first, or wait for a queue slot.' });
    }
    try {
      const track = await navidrome.getTrack(id);
      if (!track) return res.status(404).json({ error: 'Track not found.' });
      const error = radio.enqueue(track);
      if (error) return res.status(409).json({ error });
      res.json(radio.status(client));
    } catch (error) {
      console.error('Dashboard music queue failed:', error.message);
      res.status(502).json({ error: 'Could not load that track from Navidrome.' });
    }
  });

  router.post('/control', (req, res) => {
    const action = req.body?.action;
    if (!['pause', 'resume', 'skip'].includes(action)) {
      return res.status(400).json({ error: 'Unknown playback action.' });
    }
    if (!radio.control(action)) return res.status(409).json({ error: 'No track to control right now.' });
    res.json(radio.status(client));
  });

  return router;
};
