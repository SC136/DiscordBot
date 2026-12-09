const { EmbedBuilder, InteractionContextType, SlashCommandBuilder, escapeMarkdown } = require('discord.js');
const { prefix } = require('../../config.json');
const navidrome = require('../../utils/navidrome');

const pageSize = 10;
const maxPage = Math.floor(2_147_483_647 / pageSize);
const description = 'List songs from the Navidrome library';

module.exports = {
  data: new SlashCommandBuilder()
    .setName('songs')
    .setDescription(description)
    .setContexts(InteractionContextType.Guild)
    .addStringOption(option => option.setName('query').setDescription('Song title or artist').setMaxLength(200))
    .addIntegerOption(option => option.setName('page').setDescription('Page number').setMinValue(1).setMaxValue(maxPage)),
  name: 'songs',
  category: 'Fun',
  description,

  async run(client, message, args = []) {
    let query;
    let page;
    if (message.interaction) {
      query = message.interaction.options.getString('query')?.trim() ?? '';
      page = message.interaction.options.getInteger('page') ?? 1;
    } else {
      const pageFlag = args.indexOf('--page');
      if (pageFlag !== -1 && pageFlag !== args.length - 2) {
        return message.reply(`Use \`${prefix}songs [query] --page <number>\` to open a specific page.`);
      }
      query = (pageFlag === -1 ? args : args.slice(0, pageFlag)).join(' ').trim();
      page = pageFlag === -1 ? 1 : Number(args[pageFlag + 1]);
    }

    if (!Number.isInteger(page) || page < 1 || page > maxPage) {
      return message.reply('Enter a valid positive page number.');
    }
    if (!navidrome.isConfigured()) {
      return message.reply('Navidrome is not configured on this bot.');
    }

    const offset = (page - 1) * pageSize;
    let tracks;
    try {
      tracks = await navidrome.searchTracks(query, { limit: pageSize + 1, offset });
    } catch (error) {
      console.error('Could not list Navidrome songs:', error.message);
      return message.reply('Could not load songs from Navidrome.');
    }

    if (!tracks.length) {
      if (page > 1) return message.reply('No songs on that page. Try a lower page number.');
      return message.reply(query ? 'No songs match that search.' : 'The Navidrome library is empty.');
    }

    const songs = tracks.slice(0, pageSize).map((track, index) => {
      const title = track.title || 'Untitled';
      const label = track.artist ? `${title} — ${track.artist}` : title;
      const text = label.replace(/\s+/g, ' ').trim();
      return `${offset + index + 1}. ${escapeMarkdown(text.length > 150 ? text.slice(0, 149) + '…' : text)}`;
    });
    const hasNext = tracks.length > pageSize;
    const nextPage = message.interaction ? `/songs page:${page + 1}` : `${prefix}songs --page ${page + 1}`;
    const next = hasNext ? ` • Next page: ${nextPage}${query ? ' (keep your query)' : ''}` : '';
    const embed = new EmbedBuilder()
      .setTitle(query ? 'Navidrome search results' : 'Navidrome songs')
      .setDescription(songs.join('\n'))
      .setFooter({ text: `Page ${page}${next}` });
    return message.reply({ embeds: [embed], allowedMentions: { parse: [] } });
  },
};
