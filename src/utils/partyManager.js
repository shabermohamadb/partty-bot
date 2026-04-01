const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const Storage = require('../storage/jsonStorage');
const { v4: uuidv4 } = require('uuid');
const fs = require('fs');
const path = require('path');

class PartyManager {
  constructor(filePath) {
    this.storage = new Storage(filePath);
    this.parties = new Map();
    // load persisted parties (without message refs)
    const raw = this.storage.read() || {};
    Object.values(raw).forEach(p => this.parties.set(p.id, p));
  }

  async persist() {
    const obj = {};
    for (const [id, p] of this.parties.entries()) {
      const copy = Object.assign({}, p);
      // remove circular/message
      delete copy.message;
      obj[id] = copy;
    }
    await this.storage.write(obj);
  }

  async createParty(channel, organizerUser, capacities = { tank: 1, healer: 1, dps: 3 }) {
    const id = uuidv4();
    // capacities may be an object like { capacities: {...}, roleOrder: [...], header, footer }
    let meta = {};
    if (capacities && capacities.capacities) meta = capacities;
    const caps = meta.capacities || capacities;
    const roleOrder = meta.roleOrder || Object.keys(caps);

    const members = {};
    Object.keys(caps).forEach(r => members[r] = []);

    const p = {
      id,
      guildId: channel.guild ? channel.guild.id : null,
      channelId: channel.id,
      organizerId: organizerUser.id,
      capacities: caps,
      roleOrder,
      members,
      header: meta.header || 'Raid Party',
      footer: meta.footer || '',
      imageIndex: meta.imageIndex,
      createdAt: new Date().toISOString(),
      messageId: null
    };
    this.parties.set(id, p);
    await this.persist();
    return p;
  }

  attachMessage(partyId, message) {
    const p = this.parties.get(partyId);
    if (!p) throw new Error('Party not found');
    p.message = message;
    p.messageId = message.id;
    // persist messageId so party can be found after restart
    this.persist();
  }

  getParty(partyId) {
    let p = this.parties.get(partyId);
    if (!p) {
      // try loading from storage
      const raw = this.storage.read() || {};
      if (raw[partyId]) {
        p = raw[partyId];
        this.parties.set(partyId, p);
      }
    }
    return p;
  }

  findPartiesInChannel(channelId) {
    return Array.from(this.parties.values()).filter(p => p.channelId === channelId);
  }

  joinRole(partyId, role, user) {
    const p = this.parties.get(partyId);
    if (!p) return { success: false, message: 'Party not found' };
    // prevent duplicate across all roles
    for (const r of Object.keys(p.members)) {
      if (p.members[r].find(m => m.id === user.id)) return { success: false, message: 'You already joined a role.' };
    }
    if (!p.members[role]) return { success: false, message: 'Role not found.' };
    const cap = p.capacities[role] || 0;
    if (p.members[role].length >= cap) return { success: false, message: `${role} is full.` };
    p.members[role].push({ id: user.id, tag: user.tag });
    this.persist();
    return { success: true };
  }

  joinByIndex(partyId, index, user) {
    const p = this.parties.get(partyId);
    if (!p) return { success: false, message: 'Party not found' };
    const idx = parseInt(index, 10) - 1;
    if (isNaN(idx) || idx < 0 || idx >= p.roleOrder.length) return { success: false, message: 'Invalid index' };
    const role = p.roleOrder[idx];
    const res = this.joinRole(partyId, role, user);
    if (!res.success) return res;
    return { success: true, role };
  }

  leaveAllRoles(partyId, userId) {
    const p = this.parties.get(partyId);
    if (!p) return { success: false, message: 'Party not found' };
    let removed = false;
    for (const r of Object.keys(p.members)) {
      const idx = p.members[r].findIndex(m => m.id === userId);
      if (idx !== -1) {
        p.members[r].splice(idx, 1);
        removed = true;
      }
    }
    if (!removed) return { success: false, message: 'You are not in the party.' };
    this.persist();
    return { success: true };
  }

  resetParty(partyId) {
    const p = this.parties.get(partyId);
    if (!p) return false;
    Object.keys(p.members).forEach(r => p.members[r] = []);
    this.persist();
    return true;
  }

  buildEmbed(partyId) {
    const p = this.parties.get(partyId);
    if (!p) return new EmbedBuilder().setTitle('Party not found');
    const embed = new EmbedBuilder()
      .setTimestamp(new Date(p.createdAt));

    // Put full header into the description only (avoid showing header twice as title+description)
    let desc = '';
    if (p.header) desc += `**${p.header}**\n\n`;
    desc += `Organizer: <@${p.organizerId}>`;
    embed.setDescription(desc);

    // attach image if available
    if (typeof p.imageIndex === 'number') {
      const imgDir = path.join(__dirname, '..', 'bot image');
      try {
        const files = fs.existsSync(imgDir) ? fs.readdirSync(imgDir).filter(f => /\.(jpe?g|png|gif)$/i.test(f)) : [];
        if (files[p.imageIndex]) embed.setImage(`attachment://${files[p.imageIndex]}`);
      } catch (e) {}
    }

    for (const r of p.roleOrder) {
      const cnt = p.members[r] ? p.members[r].length : 0;
      const cap = p.capacities[r] || 0;
      embed.addFields({ name: `${r} [${cnt}/${cap}]`, value: this._fmtList(p.members[r]), inline: false });
    }

    if (p.footer) embed.setFooter({ text: p.footer + ' • UTC ' + new Date().toISOString() });
    return embed;
  }

  buildComponents(partyId) {
    const p = this.parties.get(partyId);
    if (!p) return [];
    const row = new ActionRowBuilder();
    // create one button per role (limit to 5 per row)
    const comps = [];
    for (let idx = 0; idx < p.roleOrder.length; idx++) {
      const r = p.roleOrder[idx];
      const cnt = p.members[r] ? p.members[r].length : 0;
      const cap = p.capacities[r] || 0;
      const id = `join:${partyId}:${idx}`; // use index to ensure uniqueness
      const label = `${r} (${cnt}/${cap})`;
      comps.push(new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(ButtonStyle.Primary));
    }
    comps.push(new ButtonBuilder().setCustomId(`leave:${partyId}`).setLabel('Leave').setStyle(ButtonStyle.Secondary));
    comps.push(new ButtonBuilder().setCustomId(`reset:${partyId}:${p.organizerId}`).setLabel('Reset').setStyle(ButtonStyle.Danger));

    // group into rows of up to 5
    const rows = [];
    for (let i = 0; i < comps.length; i += 5) {
      const r = new ActionRowBuilder();
      r.addComponents(comps.slice(i, i + 5));
      rows.push(r);
    }
    return rows;
  }

  _fmtList(arr) {
    if (!arr || !arr.length) return 'Open — click to join';
    return arr.map(m => `• <@${m.id}>`).join('\n');
  }
}

module.exports = PartyManager;
