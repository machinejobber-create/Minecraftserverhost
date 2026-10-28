'use strict';
// Slash commands. Admin commands need "Manage Server" (Founder/Admin); staff commands need "Manage Messages"
// (Moderator/Support Team too). Discord hides commands from people who can't use them.
const {
  SlashCommandBuilder, PermissionFlagsBits, InteractionContextType, ChannelType, EmbedBuilder, MessageFlags,
  ActionRowBuilder, ButtonBuilder, ButtonStyle,
} = require('discord.js');
const { BRAND, SITE, YOUTUBE_URL, SUGGEST_URL } = require('./config');
const { STATUS } = require('./embeds');
const { statsMessage } = require('./stats');

const ADMIN = PermissionFlagsBits.ManageGuild;
const STAFF = PermissionFlagsBits.ManageMessages;
const cmd = (name, description, perms) => {
  const c = new SlashCommandBuilder().setName(name).setDescription(description).setContexts(InteractionContextType.Guild);
  if (perms) c.setDefaultMemberPermissions(perms);
  return c;
};

const definitions = [
  cmd('help', 'Show the Tree Host bot commands'),
  cmd('stats', 'Show members, open tickets, public servers online and the launch fund'),
  cmd('link', 'Link your Tree Host account to get your Customer, Supporter or Creator role'),
  cmd('links', 'Tree Host links: the demo, guides, status, pricing and the launch fund'),
  cmd('suggest', 'Got an idea for Tree Host? Send it in the suggestions form'),
  cmd('announce', 'Post an announcement in #announcements', ADMIN)
    .addStringOption((o) => o.setName('title').setDescription('Headline').setRequired(true).setMaxLength(256))
    .addStringOption((o) => o.setName('message').setDescription('Text (use \\n for a new line)').setRequired(true).setMaxLength(4000))
    .addBooleanOption((o) => o.setName('ping').setDescription('Ping the 📢 Announcements role (default: yes)'))
    .addAttachmentOption((o) => o.setName('image').setDescription('Optional image')),
  cmd('status', 'Update #status (online, maintenance, outage...)', ADMIN)
    .addStringOption((o) => o.setName('state').setDescription('Current state').setRequired(true)
      .addChoices(...Object.entries(STATUS).map(([value, s]) => ({ name: `${s.icon} ${s.label}`, value }))))
    .addStringOption((o) => o.setName('message').setDescription('What is happening (optional)').setMaxLength(1000))
    .addBooleanOption((o) => o.setName('ping').setDescription('Ping the 📊 Status Updates role (default: yes)')),
  cmd('goal', 'Update the launch fund progress bar', ADMIN)
    .addNumberOption((o) => o.setName('raised').setDescription('Total raised so far, in dollars').setRequired(true).setMinValue(0))
    .addNumberOption((o) => o.setName('target').setDescription('Goal in dollars (default 50)').setMinValue(1))
    .addBooleanOption((o) => o.setName('announce').setDescription('Also post the update in #announcements')),
  cmd('supporter', 'Give someone the Supporter 💚 role (donors)', ADMIN)
    .addUserOption((o) => o.setName('user').setDescription('Who donated').setRequired(true))
    .addBooleanOption((o) => o.setName('thank').setDescription('Post a public thank-you in #general (default: yes)')),
  cmd('creator', 'Give someone the 🎥 Creator role (YouTubers promoting Tree Host)', ADMIN)
    .addUserOption((o) => o.setName('user').setDescription('The creator').setRequired(true))
    .addBooleanOption((o) => o.setName('welcome').setDescription('Post a welcome in #general (default: yes)')),
  cmd('say', 'Make the bot post a message', ADMIN)
    .addStringOption((o) => o.setName('message').setDescription('Text (use \\n for a new line)').setRequired(true).setMaxLength(2000))
    .addChannelOption((o) => o.setName('channel').setDescription('Where (default: here)')
      .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)),
  cmd('youtube-check', 'Check for new Tree Host videos right now', ADMIN),
  cmd('youtube-post', 'Post a Tree Host video in #youtube as an embed', ADMIN)
    .addStringOption((o) => o.setName('video').setDescription('Video link or ID (default: the newest upload)'))
    .addBooleanOption((o) => o.setName('ping').setDescription('Ping the 🎬 YouTube role (default: no)')),
  cmd('setup', 'Re-run the server setup (roles, channels, embeds, AutoMod)', ADMIN),
  cmd('customer', 'Give someone the Customer role', STAFF)
    .addUserOption((o) => o.setName('user').setDescription('The customer').setRequired(true)),
  cmd('ticket', 'Manage the ticket you are in', STAFF)
    .addSubcommand((s) => s.setName('add').setDescription('Add someone to this ticket')
      .addUserOption((o) => o.setName('user').setDescription('Who').setRequired(true)))
    .addSubcommand((s) => s.setName('remove').setDescription('Remove someone from this ticket')
      .addUserOption((o) => o.setName('user').setDescription('Who').setRequired(true)))
    .addSubcommand((s) => s.setName('close').setDescription('Close this ticket (saves a transcript)')),
  cmd('purge', 'Delete recent messages in this channel', STAFF)
    .addIntegerOption((o) => o.setName('amount').setDescription('How many (1-100)').setRequired(true).setMinValue(1).setMaxValue(100)),
  cmd('slowmode', 'Set slowmode for this channel', STAFF)
    .addIntegerOption((o) => o.setName('seconds').setDescription('0 turns it off (max 21600)').setRequired(true).setMinValue(0).setMaxValue(21600)),
];

const ephemeral = (content) => ({ content, flags: MessageFlags.Ephemeral });
const button = (label, url, emoji) => new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(label).setURL(url).setEmoji(emoji);
const siteUrl = () => (process.env.TREEHOST_PUBLIC_URL || SITE).replace(/\/$/, '');

/** /link: how to connect a Tree Host account, with a button straight to the Link Discord button on the site. */
function linkMessage() {
  const embed = new EmbedBuilder().setColor(BRAND).setTitle('Link your Tree Host account')
    .setDescription([
      'Link once and your roles stay up to date by themselves:',
      '• **Customer** while you have a plan',
      '• **🌟 Founding Lifetime** and **Supporter 💚** if you backed the launch',
      '• **🎥 Creator** if you are in the creator program',
      '',
      'Press the button, sign in, then **Link Discord**. Your roles arrive within a minute.',
    ].join('\n'));
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(button('Link my account', `${siteUrl()}/dashboard?link=discord`, '🔗'))] };
}

/** /links: the pages people ask for most. */
function linksMessage() {
  const u = siteUrl();
  const embed = new EmbedBuilder().setColor(BRAND).setTitle('Tree Host links')
    .setDescription([
      `🎮 **Demo**: try the real dashboard: ${u}/dashboard?demo=1`,
      `📚 **Guides**: ${u}/help.html`,
      `💲 **Pricing**: ${u}/#pricing`,
      `📊 **Status**: ${u}/status`,
      `🌱 **Launch fund**: ${u}/contribute`,
      `🎥 **Creator program**: ${u}/creators`,
      `▶️ **YouTube**: ${YOUTUBE_URL}`,
      `💡 **Suggestions**: ${SUGGEST_URL}`,
    ].join('\n'));
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(button('Open the demo', `${u}/dashboard?demo=1`, '🎮'), button('Link my account', `${u}/dashboard?link=discord`, '🔗'))] };
}
/** /suggest: the suggestions form, for ideas and feature requests. */
function suggestMessage() {
  const embed = new EmbedBuilder().setColor(BRAND).setTitle('💡 Got an idea for Tree Host?')
    .setDescription('Tell us what you\'d like to see: a feature, a fix, a plan, anything. Every suggestion is read by the team.');
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(button('Send a suggestion', SUGGEST_URL, '💡'))] };
}
const lines = (s) => s.replace(/\\n/g, '\n');

/** ctx: { state, save, role, channel, refreshEmbed, closeTicket, checkYoutube, runSetup } */
async function handle(i, ctx) {
  const { state, save, role, channel } = ctx;
  switch (i.commandName) {
    case 'help': {
      const staff = i.memberPermissions.has(STAFF);
      const admin = i.memberPermissions.has(ADMIN);
      const out = ['**Tree Host bot**', `Verify in <#${channel('welcome')}> · pings in <#${channel('roles')}> · help in <#${channel('getHelp')}>`];
      out.push('', '**Everyone**', '`/stats` — members, open tickets, public servers online and launch fund',
        '`/link` — link your Tree Host account and get your roles', '`/links` — the demo, guides, status, pricing and launch fund',
        '`/suggest` — send an idea or feature request');
      if (staff) out.push('', '**Staff**', '`/ticket add|remove|close` · `/customer` · `/purge` · `/slowmode`');
      if (admin) out.push('', '**Admin**', '`/announce` · `/status` · `/goal` · `/supporter` · `/creator` · `/say` · `/youtube-check` · `/youtube-post` · `/setup`');
      return i.reply(ephemeral(out.join('\n')));
    }

    case 'link': {
      // Only the person who asked sees it. The roles come from rolesync once the account is linked on the site.
      return i.reply({ ...linkMessage(), flags: MessageFlags.Ephemeral });
    }

    case 'links': {
      return i.reply({ ...linksMessage(), flags: MessageFlags.Ephemeral });
    }

    case 'suggest': {
      return i.reply({ ...suggestMessage(), flags: MessageFlags.Ephemeral });
    }

    case 'stats': {
      await i.deferReply(); // Discord needs an acknowledgement before the website requests finish.
      return i.editReply(await statsMessage(i.guild));
    }

    case 'announce': {
      const ch = await i.guild.channels.fetch(channel('announcements'));
      const ping = i.options.getBoolean('ping') ?? true;
      const image = i.options.getAttachment('image');
      const embed = new EmbedBuilder().setColor(BRAND).setTitle(i.options.getString('title'))
        .setDescription(lines(i.options.getString('message'))).setTimestamp()
        .setFooter({ text: `Posted by ${i.member.displayName}`, iconURL: i.user.displayAvatarURL() });
      if (image && (image.contentType || '').startsWith('image/')) embed.setImage(image.url);
      const msg = await ch.send({
        content: ping && role('pingAnnouncements') ? `<@&${role('pingAnnouncements')}>` : undefined,
        embeds: [embed], allowedMentions: { roles: ping ? [role('pingAnnouncements')].filter(Boolean) : [] },
      });
      if (ch.type === ChannelType.GuildAnnouncement) await msg.crosspost().catch(() => {});
      return i.reply(ephemeral(`Posted: ${msg.url}`));
    }

    case 'status': {
      const st = i.options.getString('state');
      const message = i.options.getString('message');
      const ping = i.options.getBoolean('ping') ?? true;
      state.status = { state: st, message: message || null, updatedAt: Date.now() };
      save();
      await ctx.refreshEmbed('status');
      const s = STATUS[st];
      const ch = await i.guild.channels.fetch(channel('status'));
      const msg = await ch.send({
        content: `${ping && role('pingStatus') ? `<@&${role('pingStatus')}> ` : ''}${s.icon} **${s.label}**${message ? `: ${lines(message)}` : ''}`,
        allowedMentions: { roles: ping ? [role('pingStatus')].filter(Boolean) : [] },
      });
      if (ch.type === ChannelType.GuildAnnouncement) await msg.crosspost().catch(() => {});
      return i.reply(ephemeral(`Status is now ${s.icon} ${s.label}.`));
    }

    case 'goal': {
      const raised = Math.round(i.options.getNumber('raised') * 100) / 100;
      const target = i.options.getNumber('target') ?? (state.goal && state.goal.target) ?? 50;
      const before = (state.goal && state.goal.raised) || 0;
      state.goal = { raised, target };
      save();
      await ctx.refreshEmbed('launchFund');
      if (i.options.getBoolean('announce')) {
        const ch = await i.guild.channels.fetch(channel('announcements'));
        const reached = raised >= target && before < target;
        const msg = await ch.send({
          content: role('pingAnnouncements') ? `<@&${role('pingAnnouncements')}>` : undefined,
          allowedMentions: { roles: [role('pingAnnouncements')].filter(Boolean) },
          embeds: [new EmbedBuilder().setColor(BRAND)
            .setTitle(reached ? '🎉 We hit the launch goal!' : '💚 Launch fund update')
            .setDescription(reached
              ? `We raised **$${raised}**: Tree Host is getting a real server! Thank you to everyone who donated and shared. 🌳`
              : `**$${raised} of $${target}** raised so far. Thank you! See <#${channel('launchFund')}> to help.`)],
        });
        if (ch.type === ChannelType.GuildAnnouncement) await msg.crosspost().catch(() => {});
      }
      // The bot reads the real total from the site, so a typed number only lasts until its next check.
      return i.reply(ephemeral(`Launch fund updated: $${raised} of $${target}.${process.env.TREEHOST_PUBLIC_URL ? ' The bot checks the website every 5 minutes and will replace this with the site\'s total. To count money raised outside the site, set "Raised elsewhere" in the Staff Console.' : ''}`));
    }

    case 'supporter': {
      const member = await i.guild.members.fetch(i.options.getUser('user').id);
      await member.roles.add(role('supporter'), `Supporter role from ${i.user.tag}`);
      if (i.options.getBoolean('thank') ?? true) {
        const general = await i.guild.channels.fetch(channel('general')).catch(() => null);
        if (general) await general.send({ content: `💚 Huge thanks to ${member} for supporting Tree Host!`, allowedMentions: { users: [member.id] } });
      }
      return i.reply(ephemeral(`${member} is now a <@&${role('supporter')}>.`));
    }

    case 'creator': {
      const member = await i.guild.members.fetch(i.options.getUser('user').id);
      await member.roles.add(role('creator'), `Creator role from ${i.user.tag}`);
      if (i.options.getBoolean('welcome') ?? true) {
        const general = await i.guild.channels.fetch(channel('general')).catch(() => null);
        if (general) await general.send({ content: `🎥 Welcome ${member}, who's helping spread the word about Tree Host!`, allowedMentions: { users: [member.id] } });
      }
      return i.reply(ephemeral(`${member} is now a <@&${role('creator')}>. Their free server: create a promo code in the Tree Host admin panel (Admin → Promo codes).`));
    }

    case 'customer': {
      const member = await i.guild.members.fetch(i.options.getUser('user').id);
      await member.roles.add(role('customer'), `Customer role from ${i.user.tag}`);
      return i.reply(ephemeral(`${member} is now a <@&${role('customer')}>.`));
    }

    case 'say': {
      const ch = i.options.getChannel('channel') || i.channel;
      const msg = await ch.send({ content: lines(i.options.getString('message')), allowedMentions: { parse: [] } });
      return i.reply(ephemeral(`Sent: ${msg.url}`));
    }

    case 'youtube-check': {
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      const posted = await ctx.checkYoutube();
      return i.editReply(posted ? `Posted ${posted} new video(s) in <#${channel('youtube')}>.` : 'No new videos.');
    }

    case 'youtube-post': {
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      const videos = await ctx.fetchVideos();
      const want = i.options.getString('video');
      const id = want && (/(?:v=|shorts\/|youtu\.be\/)([\w-]{11})/.exec(want) || [null, want.trim()])[1];
      const v = id ? videos.find((x) => x.id === id) : videos[0];
      if (!v) return i.editReply(id ? "That video isn't in the channel's feed (the feed has the 15 newest uploads)." : 'No videos found.');
      const result = await ctx.postVideo(v, i.options.getBoolean('ping') ?? false);
      if (result.duplicate) return i.editReply('That video has already been announced in #youtube. I did not post it again.');
      return i.editReply(`Posted: ${result.message.url}`);
    }

    case 'setup': {
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      const out = await ctx.runSetup();
      return i.editReply('```\n' + out.slice(-1900) + '\n```');
    }

    case 'ticket': {
      const owner = (i.channel.topic || '').startsWith('ticket:') ? i.channel.topic.slice(7) : null;
      if (!owner) return i.reply(ephemeral('Use this inside a ticket channel.'));
      const sub = i.options.getSubcommand();
      if (sub === 'close') return ctx.closeTicket(i);
      const user = i.options.getUser('user');
      if (sub === 'add') {
        await i.channel.permissionOverwrites.edit(user.id, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true });
        return i.reply({ content: `Added ${user} to this ticket.`, allowedMentions: { users: [user.id] } });
      }
      if (user.id === owner) return i.reply(ephemeral("You can't remove the person who opened the ticket. Close it instead."));
      await i.channel.permissionOverwrites.delete(user.id);
      return i.reply({ content: `Removed ${user} from this ticket.`, allowedMentions: { parse: [] } });
    }

    case 'purge': {
      const n = i.options.getInteger('amount');
      const deleted = await i.channel.bulkDelete(n, true);
      return i.reply(ephemeral(`Deleted ${deleted.size} message(s).${deleted.size < n ? ' (Discord only lets bots bulk-delete messages from the last 14 days.)' : ''}`));
    }

    case 'slowmode': {
      const sec = i.options.getInteger('seconds');
      if (!('setRateLimitPerUser' in i.channel) || i.channel.type === ChannelType.GuildAnnouncement) return i.reply(ephemeral("This channel doesn't support slowmode."));
      await i.channel.setRateLimitPerUser(sec, `Set by ${i.user.tag}`);
      return i.reply(ephemeral(sec ? `Slowmode set to ${sec}s.` : 'Slowmode is off.'));
    }

    default:
      return i.reply(ephemeral('Unknown command.'));
  }
}

module.exports = { definitions, handle, linkMessage, linksMessage, suggestMessage };
