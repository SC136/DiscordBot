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

async function playRadio(channel, { controller, requests }) {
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
      const { finished } = await startTrack(channel, track, signal);
      lastTrackId = track?.id;
      console.log(`Music radio started a track in channel ${channel.id}.`);
      await finished;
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

module.exports = { channelId, register, enqueue };
