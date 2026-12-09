const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType, ContainerBuilder,
  InteractionContextType, MessageFlags, SeparatorBuilder, SlashCommandBuilder,
  TextDisplayBuilder, escapeMarkdown,
} = require('discord.js');
const navidrome = require('../../utils/navidrome');

const pageSize = 10;
const description = 'List songs from the Navidrome library';

function renderPage(query, page, tracks, expired = false) {
  const rows = tracks.slice(0, pageSize).map((track, index) => {
    const title = track.title || 'Untitled';
    const label = track.artist ? `${title} — ${track.artist}` : title;
    const text = label.replace(/\s+/g, ' ').trim();
    const number = (page - 1) * pageSize + index + 1;
    return `${number}. ${escapeMarkdown(text.length > 150 ? text.slice(0, 149) + '…' : text)}`;
  });
  const heading = query ? 'Navidrome search results' : 'Navidrome songs';
  const controls = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('songs:previous').setLabel('Previous')
      .setStyle(ButtonStyle.Secondary).setDisabled(expired || page === 1),
    new ButtonBuilder().setCustomId('songs:page').setLabel(`Page ${page}`)
      .setStyle(ButtonStyle.Secondary).setDisabled(true),
    new ButtonBuilder().setCustomId('songs:next').setLabel('Next')
      .setStyle(ButtonStyle.Primary).setDisabled(expired || tracks.length <= pageSize),
  );
  const list = new ContainerBuilder()
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## ${heading}`))
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(rows.join('\n')))
    .addActionRowComponents(controls);
  return { flags: MessageFlags.IsComponentsV2, components: [list], allowedMentions: { parse: [] } };
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('songs')
    .setDescription(description)
    .setContexts(InteractionContextType.Guild)
    .addStringOption(option => option.setName('query').setDescription('Song title or artist').setMaxLength(200)),
  name: 'songs',
  category: 'Fun',
  description,

  async run(client, message, args = []) {
    if (!navidrome.isConfigured()) return message.reply('Navidrome is not configured on this bot.');

    const query = (message.interaction ? message.interaction.options.getString('query') ?? '' : args.join(' ')).trim();
    const loadPage = page => navidrome.searchTracks(query, { limit: pageSize + 1, offset: (page - 1) * pageSize });
    let page = 1;
    let tracks;
    try {
      tracks = await loadPage(page);
    } catch (error) {
      console.error('Could not list Navidrome songs:', error.message);
      return message.reply('Could not load songs from Navidrome.');
    }
    if (!tracks.length) {
      return message.reply(query ? 'No songs match that search.' : 'The Navidrome library is empty.');
    }

    const response = await message.reply(renderPage(query, page, tracks));
    if (tracks.length <= pageSize) return response;

    const collector = response.createMessageComponentCollector({
      componentType: ComponentType.Button,
      filter: interaction => ['songs:previous', 'songs:next'].includes(interaction.customId),
      idle: 120_000,
    });
    let loading = false;
    collector.on('collect', async interaction => {
      if (interaction.user.id !== message.author.id) {
        await interaction.reply({
          content: 'Start your own song list to browse pages.',
          flags: MessageFlags.Ephemeral,
        }).catch(() => {});
        return;
      }
      if (loading) {
        await interaction.deferUpdate().catch(() => {});
        return;
      }
      const nextPage = page + (interaction.customId === 'songs:next' ? 1 : -1);
      loading = true;
      try {
        await interaction.deferUpdate();
        if (nextPage < 1 || (nextPage > page && tracks.length <= pageSize)) return;
        const nextTracks = await loadPage(nextPage);
        if (collector.ended) return;
        if (!nextTracks.length) {
          tracks = tracks.slice(0, pageSize);
          await response.edit(renderPage(query, page, tracks));
          return;
        }
        await response.edit(renderPage(query, nextPage, nextTracks));
        page = nextPage;
        tracks = nextTracks;
      } catch (error) {
        console.error('Could not turn Navidrome songs page:', error.message);
        await interaction.followUp({
          content: 'Could not load that page. Try again.',
          flags: MessageFlags.Ephemeral,
        }).catch(() => {});
      } finally {
        loading = false;
        if (collector.ended) await response.edit(renderPage(query, page, tracks, true)).catch(() => {});
      }
    });
    collector.on('end', () => {
      if (!loading) response.edit(renderPage(query, page, tracks, true)).catch(() => {});
    });
    return response;
  },
};
