const path = require('node:path');
const { ActivityType } = require('discord.js');
const {
  AudioPlayerStatus, VoiceConnectionStatus, createAudioPlayer, createAudioResource,
  entersState, getVoiceConnection, joinVoiceChannel,
} = require('@discordjs/voice');
const navidrome = require('./navidrome');

const samplePath = path.join(__dirname, '..', 'audio.mp3');
const activeGuilds = new Set();
const playingActivities = new Map();
const defaultActivity = {
  name: 'SC SmartTech',
  type: ActivityType.Streaming,
  url: 'https://www.twitch.tv/sc_136',
};

function updateMusicActivity(user) {
  const activity = [...playingActivities.values()].at(-1) ?? defaultActivity;
  try {
    user?.setActivity(activity);
  } catch (error) {
    console.warn('Could not update music activity:', error.message);
  }
}

function connect(channel) {
  const connection = joinVoiceChannel({
    channelId: channel.id,
    guildId: channel.guild.id,
    adapterCreator: channel.guild.voiceAdapterCreator,
  });
  connection.on('error', error => console.error('Music voice connection error:', error.message));
  return connection;
}

async function startTrack(channel, track, signal) {
  const guildId = channel.guild.id;
  if (activeGuilds.has(guildId)) throw new Error('Audio is already playing in this server.');
  signal?.throwIfAborted();
  const existing = getVoiceConnection(guildId);
  if (existing && existing.joinConfig.channelId !== channel.id) throw new Error('Voice channel changed.');

  activeGuilds.add(guildId);
  const playback = new AbortController();
  const player = createAudioPlayer();
  let connection;
  let subscription;
  let finish;
  let ended = false;
  const finished = new Promise(resolve => { finish = resolve; });
  const stop = () => {
    if (ended) return;
    ended = true;
    signal?.removeEventListener('abort', stop);
    connection?.removeListener(VoiceConnectionStatus.Destroyed, stop);
    player.removeListener(AudioPlayerStatus.Idle, stop);
    subscription?.unsubscribe();
    player.stop(true);
    playback.abort();
    if (!existing && connection && connection.state.status !== VoiceConnectionStatus.Destroyed) connection.destroy();
    activeGuilds.delete(guildId);
    if (playingActivities.delete(guildId)) updateMusicActivity(channel.client?.user);
    finish();
  };
  player.on('error', error => {
    console.error('Audio playback failed:', error.message);
    stop();
  });
  signal?.addEventListener('abort', stop, { once: true });

  let stage = 'Discord voice connection';
  try {
    connection = existing ?? connect(channel);
    connection.once(VoiceConnectionStatus.Destroyed, stop);
    await entersState(connection, VoiceConnectionStatus.Ready,
      AbortSignal.any([playback.signal, AbortSignal.timeout(10_000)]));
    stage = track ? 'Navidrome audio stream' : 'bundled audio';
    const input = track ? await navidrome.openTrack(track.id, playback.signal) : samplePath;
    playback.signal.throwIfAborted();
    stage = 'Discord audio player';
    if (connection.joinConfig.channelId !== channel.id) throw new Error('Voice channel changed.');
    subscription = connection.subscribe(player);
    if (!subscription) throw new Error('Could not subscribe the voice connection.');
    player.once(AudioPlayerStatus.Idle, stop);
    player.play(createAudioResource(input));
    await entersState(player, AudioPlayerStatus.Playing,
      AbortSignal.any([playback.signal, AbortSignal.timeout(5000)]));
    playback.signal.throwIfAborted();
    const label = track
      ? [track.title, track.artist].filter(Boolean).join(' — ')
      : 'Bundled audio sample';
    const name = label.replace(/\s+/g, ' ').trim().slice(0, 128).toWellFormed() || 'Navidrome';
    playingActivities.set(guildId, { name, type: ActivityType.Listening });
    updateMusicActivity(channel.client?.user);
    return { finished, stop, pause: () => player.pause(), resume: () => player.unpause() };
  } catch (error) {
    stop();
    if (!signal?.aborted) console.error(`Could not start audio playback at ${stage}:`, error.message);
    throw new Error(stage === 'Discord voice connection'
      ? 'The bot could not connect to Discord voice. Try again in a few seconds.'
      : 'Could not start playback. Check the bot logs for details.');
  }
}

module.exports = { connect, startTrack, activeGuilds, updateMusicActivity };
