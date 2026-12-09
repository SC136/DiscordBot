const path = require('node:path');
const { ChannelType, InteractionContextType, SlashCommandBuilder, escapeMarkdown } = require('discord.js');
const {
  AudioPlayerStatus,
  VoiceConnectionStatus,
  createAudioPlayer,
  createAudioResource,
  entersState,
  getVoiceConnection,
  joinVoiceChannel,
} = require('@discordjs/voice');
const navidrome = require('../../utils/navidrome');

const samplePath = path.join(__dirname, '..', '..', 'audio.mp3');
const activeGuilds = new Set();

module.exports = {
  data: new SlashCommandBuilder()
    .setName('play')
    .setDescription('Play a Navidrome track or the bundled audio sample')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((option) => option
      .setName('query')
      .setDescription('Song title or artist')
      .setMaxLength(200)),
  name: 'play',
  category: 'Fun',
  description: 'Play a Navidrome track or the bundled audio sample',

  async run(client, message, args = []) {
    const query = args.join(' ').trim();
    const channel = message.member?.voice.channel;
    if (channel?.type !== ChannelType.GuildVoice) {
      return message.reply('Join a voice channel first.');
    }
    const guild = channel.guild;
    if (activeGuilds.has(guild.id)) {
      return message.reply('Audio is already starting or playing in this server.');
    }

    const existingConnection = getVoiceConnection(guild.id);
    if (existingConnection && existingConnection.joinConfig.channelId !== channel.id) {
      return message.reply(`Join <#${existingConnection.joinConfig.channelId}> to hear the audio.`);
    }
    if (!channel.speakable || (!existingConnection && !channel.joinable)) {
      return message.reply('I need to be able to connect and speak in your voice channel.');
    }
    if (query && !navidrome.isConfigured()) {
      return message.reply('Navidrome is not configured on this bot.');
    }

    activeGuilds.add(guild.id);
    const playback = new AbortController();
    let connection = existingConnection;
    let subscription;
    let track;
    let stage = 'Navidrome search';
    let cleanedUp = false;
    const player = createAudioPlayer();
    const cleanup = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      player.removeListener(AudioPlayerStatus.Idle, cleanup);
      connection?.removeListener(VoiceConnectionStatus.Destroyed, cleanup);
      subscription?.unsubscribe();
      player.stop(true);
      playback.abort();
      if (!existingConnection && connection && connection.state.status !== VoiceConnectionStatus.Destroyed) {
        connection.destroy();
      }
      activeGuilds.delete(guild.id);
    };

    player.on('error', (error) => console.error('Audio playback failed:', error.message));

    try {
      if (query) {
        track = await navidrome.findTrack(query, playback.signal);
        if (!track) {
          cleanup();
          return message.reply('No matching tracks found in Navidrome.');
        }
      }

      stage = 'Discord voice connection';
      connection ??= joinVoiceChannel({
        channelId: channel.id,
        guildId: guild.id,
        adapterCreator: guild.voiceAdapterCreator,
      });
      connection.once(VoiceConnectionStatus.Destroyed, cleanup);
      await entersState(connection, VoiceConnectionStatus.Ready, 10_000);
      stage = track ? 'Navidrome audio stream' : 'bundled audio';
      const input = track ? await navidrome.openTrack(track.id, playback.signal) : samplePath;
      stage = 'Discord audio player';
      if (connection.joinConfig.channelId !== channel.id) {
        throw new Error('Voice channel changed while connecting.');
      }
      subscription = connection.subscribe(player);
      if (!subscription) {
        throw new Error('Could not subscribe the voice connection to the audio player.');
      }
      player.once(AudioPlayerStatus.Idle, cleanup);
      player.play(createAudioResource(input));
      await entersState(player, AudioPlayerStatus.Playing, 5_000);
    } catch (error) {
      cleanup();
      console.error(`Could not start audio playback at ${stage} (voice: ${connection?.state.status ?? 'not connected'}):`, error.message);
      if (stage === 'Discord voice connection') {
        return message.reply('The bot could not connect to Discord voice. Try again in a few seconds.');
      }
      return message.reply('Could not start playback. Check the bot logs for details.');
    }

    const title = track ? [track.title, track.artist].filter(Boolean).join(' — ') : 'the bundled audio sample';
    return message.reply({
      content: `Playing ${escapeMarkdown(title)} in <#${channel.id}>.`,
      allowedMentions: { parse: [] },
    });
  },
};
