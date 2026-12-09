const { ChannelType, InteractionContextType, SlashCommandBuilder, escapeMarkdown } = require('discord.js');
const { getVoiceConnection } = require('@discordjs/voice');
const navidrome = require('../../utils/navidrome');
const radio = require('../../utils/musicRadio');
const { activeGuilds, startTrack } = require('../../utils/musicPlayback');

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
    if (channel?.type !== ChannelType.GuildVoice) return message.reply('Join a voice channel first.');

    const isRadio = channel.id === radio.channelId;
    const guildId = channel.guild.id;
    if (!isRadio) {
      if (activeGuilds.has(guildId)) return message.reply('Audio is already starting or playing in this server.');
      const existing = getVoiceConnection(guildId);
      if (existing && existing.joinConfig.channelId !== channel.id) {
        return message.reply('Join <#' + existing.joinConfig.channelId + '> to hear the audio.');
      }
      if (!channel.speakable || (!existing && !channel.joinable)) {
        return message.reply('I need to be able to connect and speak in your voice channel.');
      }
    }

    let track;
    if (query) {
      if (!navidrome.isConfigured()) return message.reply('Navidrome is not configured on this bot.');
      try {
        track = await navidrome.findTrack(query);
      } catch (error) {
        console.error('Could not search Navidrome:', error.message);
        return message.reply('Could not search Navidrome. Check the bot logs for details.');
      }
      if (!track) return message.reply('No matching tracks found in Navidrome.');
    }
    if (message.member?.voice.channelId !== channel.id) return message.reply('Your voice channel changed. Try again.');

    let status;
    if (isRadio) {
      const error = radio.enqueue(track);
      if (error) return message.reply(error);
      status = 'Queued';
    } else {
      try {
        await startTrack(channel, track);
      } catch (error) {
        return message.reply(error.message);
      }
      status = 'Playing';
    }

    const title = track ? [track.title, track.artist].filter(Boolean).join(' — ') : 'the bundled audio sample';
    return message.reply({
      content: status + ' ' + escapeMarkdown(title) + ' in <#' + channel.id + '>.',
      allowedMentions: { parse: [] },
    });
  },
};
