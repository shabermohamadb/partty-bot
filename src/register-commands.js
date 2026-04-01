require('dotenv').config();
const { REST, Routes } = require('discord.js');
const token = process.env.DISCORD_TOKEN;
let clientId = process.env.CLIENT_ID;
const guildId = process.env.GUILD_ID; // optional for guild-scoped

if (!token) {
  console.error('Set DISCORD_TOKEN in .env');
  process.exit(1);
}

const commands = [
  {
    name: 'party',
    description: 'Manage a party',
    options: [
      {
        name: 'create',
        type: 1, // SUB_COMMAND
        description: 'Create a party (opens a form if no options provided)',
        options: [
          { name: 'header', type: 3, description: 'Party header/title', required: false },
          { name: 'roles', type: 3, description: 'Roles (one per line, optionally with :slots e.g. DPS:3)', required: false },
          { name: 'footer', type: 3, description: 'Party footer text', required: false },
          { name: 'thread', type: 3, description: 'Thread name to create', required: false },
          { name: 'imageindex', type: 4, description: 'Optional image index from bot image folder', required: false }
        ]
      },
      {
        name: 'join',
        type: 1,
        description: 'Join a party by id and role index (numeric)',
        options: [
          { name: 'partyid', type: 3, description: 'Party id', required: true },
          { name: 'index', type: 4, description: 'Role index number starting from 1', required: true }
        ]
      }
    ]
  }
];

const rest = new REST({ version: '10' }).setToken(token);

(async () => {
  try {
    // Auto-discover client id if not provided
    if (!clientId) {
      console.log('CLIENT_ID missing — discovering from token...');
      const me = await rest.get(Routes.user()); // /users/@me
      if (me && me.id) {
        clientId = me.id;
        console.log('Discovered client id:', clientId);
      } else {
        throw new Error('Failed to discover client id from token');
      }
    }

    if (guildId) {
      console.log('Registering commands to guild', guildId);
      await rest.put(Routes.applicationGuildCommands(clientId, guildId), { body: commands });
    } else {
      console.log('Registering global commands (may take ~1 hour)');
      await rest.put(Routes.applicationCommands(clientId), { body: commands });
    }
    console.log('Commands registered.');
  } catch (err) {
    console.error('Failed to register commands', err);
  }
})();
