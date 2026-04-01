const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } = require('discord.js');
const fs = require('fs');
const path = require('path');

module.exports = {
  data: {
    name: 'party',
    description: 'Party commands',
  },
  async execute(interaction, client) {
    const sub = interaction.options.getSubcommand(false) || 'create';

    if (sub === 'create') {
      // If options are empty, show a modal form for user input
      const rolesOption = interaction.options.getString('roles');
      if (!interaction.options.getString('header') && !rolesOption && !interaction.options.getString('footer')) {
        const modal = new ModalBuilder().setTitle('Create party').setCustomId('party_create_modal');
        const headerInput = new TextInputBuilder().setCustomId('header').setLabel('Party Header').setStyle(TextInputStyle.Paragraph).setRequired(false).setPlaceholder('Tracking 5 ut — add more details here');
        const rolesInput = new TextInputBuilder().setCustomId('roles').setLabel('Roles (one per line, optional :slots)').setStyle(TextInputStyle.Paragraph).setRequired(true).setPlaceholder('Tank:1\nHealer:1\nDPS:3');
        const footerInput = new TextInputBuilder().setCustomId('footer').setLabel('Footer (optional)').setStyle(TextInputStyle.Short).setRequired(false);
        const threadInput = new TextInputBuilder().setCustomId('thread').setLabel('Thread name (optional)').setStyle(TextInputStyle.Short).setRequired(false);
        const imageInput = new TextInputBuilder().setCustomId('imageindex').setLabel('Image index (optional)').setStyle(TextInputStyle.Short).setRequired(false).setPlaceholder('0');

        modal.addComponents(
          new ActionRowBuilder().addComponents(headerInput),
          new ActionRowBuilder().addComponents(rolesInput),
          new ActionRowBuilder().addComponents(footerInput),
          new ActionRowBuilder().addComponents(threadInput),
          new ActionRowBuilder().addComponents(imageInput)
        );

        return interaction.showModal(modal);
      }

      // Otherwise proceed with provided options (or defaults)
      const header = interaction.options.getString('header') || 'Raid Party';
      const rolesRaw = interaction.options.getString('roles') || 'Tank:1\nHealer:1\nDPS:3';
      const footer = interaction.options.getString('footer') || '';
      const threadName = interaction.options.getString('thread') || null;
      const imageIndex = interaction.options.getInteger('imageindex');

      // parse roles lines: allow "Name" or "Name:slots"
      const capacities = {};
      const roleOrder = [];
      rolesRaw.split(/\r?\n/).map(l => l.trim()).filter(Boolean).forEach(line => {
        const m = line.match(/^(.+?)\s*[:=]\s*(\d+)$/);
        if (m) {
          const name = m[1].trim();
          const slots = parseInt(m[2], 10) || 1;
          capacities[name] = slots;
          roleOrder.push(name);
        } else {
          const name = line;
          capacities[name] = capacities[name] || 1;
          roleOrder.push(name);
        }
      });

      const party = await client.partyManager.createParty(interaction.channel, interaction.user, { capacities, roleOrder, header, footer, imageIndex });

      const embed = client.partyManager.buildEmbed(party.id);
      const components = client.partyManager.buildComponents(party.id);

      // attach image file if specified
      const files = [];
      if (typeof party.imageIndex === 'number') {
        const imgDir = path.join(__dirname, '..', 'bot image');
        try {
          const all = fs.existsSync(imgDir) ? fs.readdirSync(imgDir).filter(f => /\.(jpe?g|png|gif)$/i.test(f)) : [];
          const fname = all[party.imageIndex];
          if (fname) files.push({ attachment: path.join(imgDir, fname), name: fname });
        } catch (e) { console.warn('Image attach failed', e.message); }
      }

      const msg = await interaction.channel.send({ embeds: [embed], components, files });
      party.message = msg;
      client.partyManager.attachMessage(party.id, msg);

      if (threadName) {
        try {
          await msg.startThread({ name: threadName, autoArchiveDuration: 60 });
        } catch (e) { console.warn('Thread creation failed:', e.message); }
      }

      await interaction.reply({ content: 'Party created.', ephemeral: true });
    } else if (sub === 'join') {
      const partyId = interaction.options.getString('partyid');
      const index = interaction.options.getInteger('index');
      if (!partyId || !index) return interaction.reply({ content: 'Provide partyid and index.', ephemeral: true });
      const res = client.partyManager.joinByIndex(partyId, index, interaction.user);
      if (!res.success) return interaction.reply({ content: res.message, ephemeral: true });
      const party = client.partyManager.getParty(partyId);
      if (party && party.message) await party.message.edit({ embeds: [client.partyManager.buildEmbed(partyId)], components: client.partyManager.buildComponents(partyId) });
      return interaction.reply({ content: `Joined ${res.role}`, ephemeral: true });
    } else {
      await interaction.reply({ content: 'Unknown subcommand.', ephemeral: true });
    }
  }
};
