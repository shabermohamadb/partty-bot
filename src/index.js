require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { Client, GatewayIntentBits, Partials, Collection } = require('discord.js');
const PartyManager = require('./utils/partyManager');

const token = process.env.DISCORD_TOKEN;
if (!token) {
  console.error('Missing DISCORD_TOKEN environment variable. Put it in a .env file.');
  process.exit(1);
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages
  ],
  partials: [Partials.Channel]
});

client.commands = new Collection();
const commandsPath = path.join(__dirname, 'commands');
if (fs.existsSync(commandsPath)) {
  for (const f of fs.readdirSync(commandsPath).filter(x => x.endsWith('.js'))) {
    const cmd = require(path.join(commandsPath, f));
    if (cmd.data && cmd.execute) client.commands.set(cmd.data.name, cmd);
  }
}

client.partyManager = new PartyManager(path.join(__dirname, '..', 'storage', 'parties.json'));

client.once('ready', async () => {
  console.log(`Logged in as ${client.user.tag}`);
});

client.on('interactionCreate', async (interaction) => {
  try {
    if (interaction.isChatInputCommand()) {
      const cmd = client.commands.get(interaction.commandName);
      if (!cmd) return;
      await cmd.execute(interaction, client);
    }
    if (interaction.isButton()) {
      // Support new customId patterns: join:<partyId>:<role>, leave:<partyId>, reset:<partyId>:<ownerId>
      const parts = interaction.customId.split(':');
      const action = parts[0];
      const partyId = parts[1];
      const party = client.partyManager.getParty(partyId);
      if (!party) return interaction.reply({ content: 'Party not found or expired.', ephemeral: true });

      const userId = interaction.user.id;
      if (action === 'join') {
        // join:<partyId>:<roleIndex>
        const idx = parseInt(parts[2], 10);
        if (isNaN(idx)) return interaction.reply({ content: 'Invalid role index.', ephemeral: true });
        const role = party.roleOrder[idx];
        const res = client.partyManager.joinRole(partyId, role, interaction.user);
        if (!res.success) return interaction.reply({ content: res.message, ephemeral: true });
        // update message
        if (party.message) await party.message.edit({ embeds: [client.partyManager.buildEmbed(partyId)], components: client.partyManager.buildComponents(partyId) });
        return interaction.deferUpdate();
      }

      if (action === 'leave') {
        const res = client.partyManager.leaveAllRoles(partyId, userId);
        if (!res.success) return interaction.reply({ content: res.message, ephemeral: true });
        if (party.message) await party.message.edit({ embeds: [client.partyManager.buildEmbed(partyId)], components: client.partyManager.buildComponents(partyId) });
        return interaction.deferUpdate();
      }

      if (action === 'reset') {
        // reset:<partyId>:<ownerId>
        const ownerId = parts[2];
        if (interaction.user.id !== ownerId) return interaction.reply({ content: 'Only the organizer can reset the party.', ephemeral: true });
        client.partyManager.resetParty(partyId);
        const updated = client.partyManager.getParty(partyId);
        if (updated && updated.message) await updated.message.edit({ embeds: [client.partyManager.buildEmbed(partyId)], components: client.partyManager.buildComponents(partyId) });
        return interaction.reply({ content: 'Party reset.', ephemeral: true });
      }
    }
    if (interaction.isModalSubmit()) {
      // Handle party creation modal
      if (interaction.customId === 'party_create_modal') {
        try {
          // acknowledge immediately so the client doesn't show a failure UI
          await interaction.deferReply({ ephemeral: true });
          const header = interaction.fields.getTextInputValue('header') || 'Raid Party';
          const rolesRaw = interaction.fields.getTextInputValue('roles') || 'Tank:1\nHealer:1\nDPS:3';
          const footer = interaction.fields.getTextInputValue('footer') || '';
          const threadName = interaction.fields.getTextInputValue('thread') || null;
          const imageIndexRaw = interaction.fields.getTextInputValue('imageindex');
          const imageIndex = imageIndexRaw ? parseInt(imageIndexRaw, 10) : undefined;

          // parse roles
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

          // create the party record quickly (persisted) and give immediate feedback
          const party = await client.partyManager.createParty(interaction.channel, interaction.user, { capacities, roleOrder, header, footer, imageIndex });

          await interaction.editReply({ content: 'Creating party...', ephemeral: true });

          // Send the visible party message and perform attachments/thread creation
          (async () => {
            try {
              const embed = client.partyManager.buildEmbed(party.id);
              const components = client.partyManager.buildComponents(party.id);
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
                try { await msg.startThread({ name: threadName, autoArchiveDuration: 60 }); } catch (e) { console.warn('Thread creation failed:', e.message); }
              }

              try { await interaction.editReply({ content: 'Party created.', ephemeral: true }); } catch (_) {}
            } catch (sendErr) {
              console.error('Failed to send party message:', sendErr);
              try { await interaction.followUp({ content: 'Party saved but failed to post message (check bot logs).', ephemeral: true }); } catch (_) {}
            }
          })();
        } catch (e) {
          console.error('Modal submit error', e);
          try { await interaction.editReply({ content: 'Failed to create party. Check bot logs.', ephemeral: true }); } catch (_) {}
        }
      }
    }
  } catch (err) {
    console.error('Interaction handler error', err);
    if (interaction && (interaction.replied || interaction.deferred)) return;
    try { await interaction.reply({ content: 'An internal error occurred. Check bot logs.', ephemeral: true }); } catch (e) {}
  }
});

// Message-based joins removed to avoid requiring the privileged Message Content intent.
// Global error handling for uncaught promise rejections and connection errors
process.on('unhandledRejection', (reason) => {
  console.error('Unhandled Rejection:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception:', err);
  // For network/connectivity issues, provide guidance
  if (err && err.code === 'UND_ERR_CONNECT_TIMEOUT') {
    console.error('Network connect timeout. Check internet connectivity, proxy, or firewall settings.');
  }
  // exit? keep process running so user can inspect logs
});

client.login(token);
