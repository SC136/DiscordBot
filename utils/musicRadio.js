const { setTimeout: delay } = require('node:timers/promises');
const { ChannelType } = require('discord.js');
const { entersState, getVoiceConnection, VoiceConnectionStatus } = require('@discordjs/voice');
const navidrome = require('./navidrome');
const { connect, startTrack } = require('./musicPlayback');

const channelId = process.env.RADIO_VOICE_CHANNEL_ID;
let session;

function hasListeners(channel) {
  return channel.members.some(member => !member.user.bot);
}

async function playRadio(channel, radioSession) {
  const { controller, requests } = radioSession;
  const { signal } = controller;
  let shuffle = [];
  let lastTrackId;
  while (!signal.aborted) {
    try {
      const connection = getVoiceConnection(channel.guild.id);
      if (!connection) throw new Error('Waiting for the radio voice connection.');
      await entersState(connection, VoiceConnectionStatus.Ready,
        AbortSignal.any([signal, AbortSignal.timeout(10_000)]));
      if (!requests.length && !shuffle.length) {
        shuffle = await navidrome.randomTracks(signal);
        if (shuffle.length > 1 && shuffle[0].id === lastTrackId) shuffle.push(shuffle.shift());
      }
      if (!requests.length && !shuffle.length) throw new Error('Navidrome returned no songs.');
      if (connection.state.status !== VoiceConnectionStatus.Ready ||
          getVoiceConnection(channel.guild.id) !== connection) continue;
      const track = requests.length ? requests.shift().track : shuffle.shift();
      const playback = await startTrack(channel, track, signal);
      radioSession.current = { track, playback, paused: false };
      lastTrackId = track?.id;
      console.log(`Music radio started a track in channel ${channel.id}.`);
      await playback.finished;
      radioSession.current = undefined;
    } catch (error) {
      if (signal.aborted) return;
      console.warn('Music radio will retry:', error.message);
      await delay(5000, undefined, { signal }).catch(error => {
        if (!signal.aborted) throw error;
      });
    }
  }
}

function keepConnected(channel) {
  async function join() {
    let connection;
    let retryScheduled = false;
    function retry() {
      if (retryScheduled) return;
      retryScheduled = true;
      if (connection && connection.state.status !== VoiceConnectionStatus.Destroyed) connection.destroy();
      setTimeout(join, 5000);
    }
    try {
      connection = connect(channel);
      connection.once(VoiceConnectionStatus.Disconnected, retry);
      connection.once(VoiceConnectionStatus.Destroyed, retry);
      await entersState(connection, VoiceConnectionStatus.Ready,
        AbortSignal.timeout(10_000));
      if (!retryScheduled) {
        console.log(`Music radio connected to channel ${channel.id}.`);
      }
    } catch (error) {
      console.warn('Music radio could not connect:', error.message);
      retry();
    }
  }
  join();
}

function register(client) {
  function update() {
    const channel = client.channels.cache.get(channelId);
    if (!channel?.members || !hasListeners(channel)) {
      session?.controller.abort();
      return;
    }
    if (session) return;
    session = { controller: new AbortController(), requests: [] };
    playRadio(channel, session).catch(error => console.error('Music radio stopped:', error.message)).finally(() => {
      const stoppedForEmptyChannel = session.controller.signal.aborted;
      session = undefined;
      if (stoppedForEmptyChannel) update();
    });
  }

  client.once('ready', () => {
    const channel = client.channels.cache.get(channelId);
    if (channel?.type !== ChannelType.GuildVoice || !channel.viewable || !navidrome.isConfigured()) {
      console.error(`Music radio channel ${channelId} is unavailable.`);
      return;
    }
    console.log(`Music radio enabled in channel ${channelId}.`);
    keepConnected(channel);
    update();
    client.on('voiceStateUpdate', (before, after) => {
      if (before.channelId !== after.channelId && (before.channelId === channelId || after.channelId === channelId)) update();
    });
  });
}

function enqueue(track) {
  if (!session || session.controller.signal.aborted) return 'The radio is starting. Try again in a few seconds.';
  if (session.requests.length >= 20) return 'The radio request queue is full.';
  session.requests.push({ track });
}

function trackDetails(track) {
  return track ? { id: track.id, title: track.title, artist: track.artist }
    : { title: 'Bundled audio sample' };
}

function status(client) {
  const channel = client.channels.cache.get(channelId);
  const connected = channel && getVoiceConnection(channel.guild.id)?.state.status === VoiceConnectionStatus.Ready;
  const active = session && !session.controller.signal.aborted ? session : undefined;
  return {
    available: Boolean(channel?.viewable && channel.type === ChannelType.GuildVoice && navidrome.isConfigured()),
    channel: channel?.name,
    connected: Boolean(connected),
    listeners: channel?.members?.filter(member => !member.user.bot).size ?? 0,
    acceptingRequests: Boolean(active && active.requests.length < 20),
    current: active?.current ? trackDetails(active.current.track) : null,
    paused: Boolean(active?.current?.paused),
    queue: active?.requests.map(({ track }) => trackDetails(track)) ?? [],
  };
}

function control(action) {
  const current = !session?.controller.signal.aborted && session?.current;
  if (!current) return false;
  if (action === 'skip') {
    current.playback.stop();
    session.current = undefined;
    return true;
  }
  const pause = action === 'pause';
  if (current.paused === pause) return true;
  if (!(pause ? current.playback.pause() : current.playback.resume())) return false;
  current.paused = pause;
  return true;
}

module.exports = { channelId, register, enqueue, status, control, trackDetails };
