let musicRefreshTimer;
let musicStatusRequest = 0;
let musicBusy = false;
let musicState;
const musicElement = id => document.getElementById(id);

function selectMusicView(active) {
  clearInterval(musicRefreshTimer);
  if (!active) return;
  refreshMusic();
  musicRefreshTimer = setInterval(refreshMusic, 5000);
}

async function musicApi(path = '', body) {
  const options = { headers: { 'X-Dashboard-Key': dashKey } };
  if (body) {
    options.method = 'POST';
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  const response = await fetch('/api/music' + path, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Music request failed.');
  return data;
}

function updateMusicButtons() {
  musicElement('musicPause').disabled = musicBusy || !musicState?.current;
  musicElement('musicSkip').disabled = musicBusy || !musicState?.current;
  musicElement('musicPause').textContent = musicState?.paused ? 'Resume' : 'Pause';
  musicElement('musicResults').querySelectorAll('button').forEach(button => {
    button.disabled = musicBusy || !musicState?.acceptingRequests;
  });
}

function renderMusic(state) {
  musicState = state;
  const { available, channel, connected, listeners, current, paused, queue } = state;
  musicElement('musicTrack').textContent = current?.title || 'Nothing playing';
  musicElement('musicArtist').textContent = current?.artist || '';
  musicElement('musicArtist').hidden = !current?.artist;
  const status = !available ? 'Radio unavailable' : !connected ? 'Connecting' :
    !listeners ? 'Waiting for listeners' : paused ? 'Paused' : current ? 'Playing' : 'Starting playback';
  musicElement('musicStatus').textContent = available
    ? [channel, status, `${listeners} ${listeners === 1 ? 'listener' : 'listeners'}`].join(' · ')
    : status;
  musicElement('musicQueueEmpty').hidden = queue.length > 0;
  musicElement('musicQueue').replaceChildren(...queue.map(track => {
    const row = document.createElement('li');
    row.textContent = [track.title, track.artist].filter(Boolean).join(' — ');
    return row;
  }));
  updateMusicButtons();
}

async function refreshMusic() {
  if (musicBusy) return;
  const request = ++musicStatusRequest;
  try {
    const state = await musicApi();
    if (request === musicStatusRequest) renderMusic(state);
  } catch (error) {
    if (request !== musicStatusRequest) return;
    musicState = undefined;
    musicElement('musicStatus').textContent = error.message;
    updateMusicButtons();
  }
}

async function changeMusic(path, body, success) {
  if (musicBusy) return;
  const feedback = musicElement('musicFeedback');
  musicBusy = true;
  musicStatusRequest += 1;
  updateMusicButtons();
  try {
    renderMusic(await musicApi(path, body));
    feedback.textContent = success;
  } catch (error) {
    feedback.textContent = error.message;
  } finally {
    musicBusy = false;
    updateMusicButtons();
  }
}

musicElement('musicPause').addEventListener('click', () => {
  const action = musicState?.paused ? 'resume' : 'pause';
  changeMusic('/control', { action }, action === 'resume' ? 'Playback resumed.' : 'Playback paused.');
});
musicElement('musicSkip').addEventListener('click', () => changeMusic('/control', { action: 'skip' }, 'Track skipped.'));
musicElement('musicSearch').addEventListener('submit', async event => {
  event.preventDefault();
  const query = musicElement('musicQuery').value.trim();
  const feedback = musicElement('musicFeedback');
  const results = musicElement('musicResults');
  const submit = event.currentTarget.querySelector('button[type="submit"]');
  submit.disabled = true;
  feedback.textContent = 'Searching…';
  results.replaceChildren();
  try {
    const tracks = await musicApi('/search?' + new URLSearchParams({ q: query }));
    feedback.textContent = tracks.length ? '' : 'No matching songs.';
    results.replaceChildren(...tracks.map(track => {
      const row = document.createElement('li');
      const label = document.createElement('span');
      label.textContent = [track.title, track.artist].filter(Boolean).join(' — ');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn-save btn-secondary';
      button.textContent = 'Queue';
      button.setAttribute('aria-label', 'Queue ' + label.textContent);
      button.addEventListener('click', () => changeMusic('/queue', { id: track.id }, 'Track queued.'));
      row.append(label, button);
      return row;
    }));
    updateMusicButtons();
  } catch (error) {
    feedback.textContent = error.message;
  } finally {
    submit.disabled = false;
  }
});
