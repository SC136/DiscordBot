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
    let connection;
    const disconnected = new AbortController();
    const onDisconnect = () => disconnected.abort();
    try {
      if (getVoiceConnection(channel.guild.id)) throw new Error('Another voice session is active.');
      connection = connect(channel);
      connection.once(VoiceConnectionStatus.Disconnected, onDisconnect);
      connection.once(VoiceConnectionStatus.Destroyed, onDisconnect);
      const connectionSignal = AbortSignal.any([signal, disconnected.signal]);
      await entersState(connection, VoiceConnectionStatus.Ready,
        AbortSignal.any([connectionSignal, AbortSignal.timeout(10_000)]));
      while (!connectionSignal.aborted) {
        if (!requests.length && !shuffle.length) {
          shuffle = await navidrome.randomTracks(connectionSignal);
          if (shuffle.length > 1 && shuffle[0].id === lastTrackId) shuffle.push(shuffle.shift());
        }
        if (!requests.length && !shuffle.length) throw new Error('Navidrome returned no songs.');
        const track = requests.length ? requests.shift().track : shuffle.shift();
        const { finished } = await startTrack(channel, track, connectionSignal);
        lastTrackId = track?.id;
        console.log(`Music radio started a track in channel ${channel.id}.`);
        await finished;
      }
    } catch (error) {
      if (!signal.aborted) console.warn('Music radio will retry:', error.message);
    } finally {
      connection?.removeListener(VoiceConnectionStatus.Disconnected, onDisconnect);
      connection?.removeListener(VoiceConnectionStatus.Destroyed, onDisconnect);
      if (connection && connection.state.status !== VoiceConnectionStatus.Destroyed) connection.destroy();
    }
    await delay(5000, undefined, { signal }).catch(error => {
      if (!signal.aborted) throw error;
    });
  }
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
