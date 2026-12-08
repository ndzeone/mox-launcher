import crypto from 'node:crypto';
import {
  ActionRowBuilder,
  ActivityType,
  ButtonBuilder,
  ButtonStyle,
  Client,
  EmbedBuilder,
  GatewayIntentBits,
  ModalBuilder,
  PermissionFlagsBits,
  REST,
  Routes,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
  type TextBasedChannel,
} from 'discord.js';
import { Pool } from 'pg';

const TOKEN = process.env.DISCORD_BOT_TOKEN;
const CLIENT_ID = process.env.DISCORD_CLIENT_ID;
const APPLY_CHANNEL_ID = process.env.DISCORD_APPLY_CHANNEL_ID ?? '';
const REVIEW_CHANNEL_ID = process.env.DISCORD_REVIEW_CHANNEL_ID ?? '';
const APPROVED_ROLE_ID = process.env.DISCORD_APPROVED_ROLE_ID ?? '';
const DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgres://mokh:mokh_dev_password@postgres:5432/mokh';
const SITE_URL = (process.env.PUBLIC_API_BASE_URL ?? 'https://mox.ndze.fun').replace(
  /\/$/,
  ''
);

if (!TOKEN || !CLIENT_ID) {
  console.error('Missing DISCORD_BOT_TOKEN or DISCORD_CLIENT_ID');
  process.exit(1);
}

const MOSS_COLOR = 0x86df9c;
const PENDING_COLOR = 0xe6c77a;
const DANGER_COLOR = 0xe57373;

const pool = new Pool({ connectionString: DATABASE_URL });

const commands = [
  new SlashCommandBuilder()
    .setName('status')
    .setDescription('Статус проекта Мох SMP, сайта и базы заявок'),
  new SlashCommandBuilder()
    .setName('links')
    .setDescription('Ссылки на сайт, проходки, лаунчер, Twitch, YouTube и Discord'),
  new SlashCommandBuilder()
    .setName('profile')
    .setDescription('Посмотреть публичный профиль игрока на mox.ndze.fun')
    .addStringOption((opt) =>
      opt
        .setName('username')
        .setDescription('Username игрока на сайте')
        .setRequired(true)
    ),
  new SlashCommandBuilder()
    .setName('applications')
    .setDescription('Показать нерассмотренные заявки (админ)')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder()
    .setName('setup-panel')
    .setDescription('Отправить красивую плашку подачи заявок в текущий или настроенный канал')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
].map((c) => c.toJSON());

function passLabel(passType: string): string {
  switch (passType) {
    case 'tier1':
      return '🎟️ Проходка Tier 1 (149 ₽)';
    case 'tier2':
      return '🌿 Резидент Tier 2 (299 ₽)';
    case 'tier3':
      return '👑 Патрон Tier 3 (599 ₽)';
    default:
      return '📝 Бесплатная заявка';
  }
}

function buildApplyPanelPayload() {
  const embed = new EmbedBuilder()
    .setColor(MOSS_COLOR)
    .setAuthor({
      name: 'Мох SMP · Приватный ванильный сервер',
      url: SITE_URL,
    })
    .setTitle('🌿 Подача заявки на вайтлист')
    .setDescription(
      [
        'Добро пожаловать на **Мох SMP** — уютный приватный ванильный сервер Minecraft без грифа и pay-to-win.',
        '',
        'Ты можешь подать **бесплатную заявку прямо здесь в Discord** (кнопка ниже) или оформить заявку / проходку Tier 1–3 **на нашем сайте** — обе формы связаны напрямую с администрацией!',
        '',
        `📜 Перед подачей ознакомься с правилами: ${SITE_URL}/terms`,
      ].join('\n')
    )
    .addFields(
      { name: '⏱️ Рассмотрение', value: 'Обычно до 24 часов', inline: true },
      { name: '🎮 Версия', value: 'Ваниль 1.21+', inline: true },
      { name: '🌐 Сайт', value: SITE_URL, inline: true }
    )
    .setFooter({ text: 'Мох SMP · mox.ndze.fun' });

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId('open_apply_modal')
      .setLabel('Подать бесплатную заявку')
      .setEmoji('📝')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setLabel('Сайт и проходки')
      .setEmoji('🌐')
      .setStyle(ButtonStyle.Link)
      .setURL(`${SITE_URL}/passes`)
  );

  return { embeds: [embed], components: [row] };
}

interface AppRow {
  id: string;
  minecraft_username: string;
  discord_tag: string;
  discord_user_id: string | null;
  age: number | null;
  about_text: string;
  plans_text: string;
  pass_type: string;
  source: string;
  created_at: Date;
}

function buildReviewCard(app: AppRow) {
  const sourceBadge =
    app.source === 'discord' ? '💬 Из Discord' : '🌐 С сайта mox.ndze.fun';
  const discordMention = app.discord_user_id
    ? `<@${app.discord_user_id}> (${app.discord_tag})`
    : app.discord_tag;

  const embed = new EmbedBuilder()
    .setColor(PENDING_COLOR)
    .setAuthor({
      name: `Новая заявка на сервер · ${sourceBadge}`,
    })
    .setTitle(`🧱 ${app.minecraft_username}`)
    .setThumbnail(
      `https://mc-heads.net/avatar/${encodeURIComponent(app.minecraft_username)}/128`
    )
    .addFields(
      { name: '🎮 Ник Minecraft', value: `\`${app.minecraft_username}\``, inline: true },
      { name: '👤 Discord', value: discordMention, inline: true },
      { name: '🎂 Возраст', value: app.age ? String(app.age) : 'Не указан', inline: true },
      { name: '🎟️ Формат входа', value: passLabel(app.pass_type), inline: false },
      { name: '📖 О себе', value: app.about_text.slice(0, 900) || '—' },
      { name: '🏗️ Планы на сезон', value: app.plans_text.slice(0, 900) || '—' }
    )
    .setFooter({ text: `ID: ${app.id.slice(0, 8)} · Статус: Ожидает решения` })
    .setTimestamp(new Date(app.created_at));

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`approve_app:${app.id}`)
      .setLabel('Принять в вайтлист')
      .setEmoji('✅')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`reject_app:${app.id}`)
      .setLabel('Отклонить')
      .setEmoji('❌')
      .setStyle(ButtonStyle.Danger)
  );

  return { embeds: [embed], components: [row] };
}

async function ensureApplyPanelPosted(c: Client<true>) {
  if (!APPLY_CHANNEL_ID) return;
  try {
    const ch = await c.channels.fetch(APPLY_CHANNEL_ID);
    if (!ch || !ch.isTextBased() || !('send' in ch)) {
      console.warn('Apply channel is not a sendable text channel:', APPLY_CHANNEL_ID);
      return;
    }

    // Check last 15 messages so we don't duplicate the panel on restart
    const recent = await ch.messages.fetch({ limit: 15 }).catch(() => null);
    const alreadyPosted = recent?.some(
      (m) =>
        m.author.id === c.user.id &&
        m.components.some((r) =>
          'components' in r &&
          r.components.some((comp) => 'customId' in comp && comp.customId === 'open_apply_modal')
        )
    );
    if (alreadyPosted) {
      console.log('Apply panel already present in channel', APPLY_CHANNEL_ID);
      return;
    }

    await ch.send(buildApplyPanelPayload());
    console.log('Posted apply panel in channel', APPLY_CHANNEL_ID);
  } catch (err) {
    console.error('Could not post apply panel (check bot permissions in channel):', err);
  }
}

async function pollNewApplications(c: Client<true>) {
  if (!REVIEW_CHANNEL_ID) return;
  try {
    const res = await pool.query<AppRow>(
      `SELECT id, minecraft_username, discord_tag, discord_user_id, age, about_text, plans_text, pass_type, source, created_at
       FROM server_applications
       WHERE notified_in_discord = FALSE
       ORDER BY created_at ASC
       LIMIT 5`
    );
    if (res.rows.length === 0) return;

    const ch = await c.channels.fetch(REVIEW_CHANNEL_ID);
    if (!ch || !ch.isTextBased() || !('send' in ch)) return;

    for (const app of res.rows) {
      await ch.send(buildReviewCard(app));
      await pool.query(
        'UPDATE server_applications SET notified_in_discord = TRUE WHERE id = $1',
        [app.id]
      );
      console.log(`Forwarded application ${app.id.slice(0, 8)} (${app.minecraft_username}) to review channel`);
    }
  } catch (err) {
    console.error('Application poll error:', err);
  }
}

async function registerSlashCommands() {
  const rest = new REST({ version: '10' }).setToken(TOKEN!);
  await rest.put(Routes.applicationCommands(CLIENT_ID!), { body: commands });
  console.log('Registered Mox slash commands globally.');
}

const client = new Client({
  intents: [GatewayIntentBits.Guilds],
});

client.once('ready', async (c) => {
  console.log(`Mox bot logged in as ${c.user.tag}`);
  c.user.setActivity('mox.ndze.fun · Мох SMP', { type: ActivityType.Playing });

  await ensureApplyPanelPosted(c);
  await pollNewApplications(c);
  setInterval(() => void pollNewApplications(c), 5000);
});

client.on('interactionCreate', async (interaction) => {
  try {
    // 1. Open Discord Application Modal
    if (interaction.isButton() && interaction.customId === 'open_apply_modal') {
      const modal = new ModalBuilder()
        .setCustomId('submit_apply_modal')
        .setTitle('Заявка на Мох SMP');

      const nickInput = new TextInputBuilder()
        .setCustomId('mc_nick')
        .setLabel('Твой ник в Minecraft (3–16 символов)')
        .setPlaceholder('Steve_123')
        .setStyle(TextInputStyle.Short)
        .setMinLength(3)
        .setMaxLength(16)
        .setRequired(true);

      const ageInput = new TextInputBuilder()
        .setCustomId('age')
        .setLabel('Твой возраст')
        .setPlaceholder('18')
        .setStyle(TextInputStyle.Short)
        .setMaxLength(2)
        .setRequired(false);

      const aboutInput = new TextInputBuilder()
        .setCustomId('about')
        .setLabel('Расскажи о себе')
        .setPlaceholder('Опыт в Minecraft, любимый стиль игры…')
        .setStyle(TextInputStyle.Paragraph)
        .setMinLength(10)
        .setMaxLength(500)
        .setRequired(true);

      const plansInput = new TextInputBuilder()
        .setCustomId('plans')
        .setLabel('Планы на сезон')
        .setPlaceholder('Что хочешь построить, какие ивенты/проекты интересны?')
        .setStyle(TextInputStyle.Paragraph)
        .setMinLength(10)
        .setMaxLength(500)
        .setRequired(true);

      modal.addComponents(
        new ActionRowBuilder<TextInputBuilder>().addComponents(nickInput),
        new ActionRowBuilder<TextInputBuilder>().addComponents(ageInput),
        new ActionRowBuilder<TextInputBuilder>().addComponents(aboutInput),
        new ActionRowBuilder<TextInputBuilder>().addComponents(plansInput)
      );

      await interaction.showModal(modal);
      return;
    }

    // 2. Handle Discord Modal Submission -> Save to PostgreSQL & Post to Review Channel
    if (interaction.isModalSubmit() && interaction.customId === 'submit_apply_modal') {
      const mcNick = interaction.fields.getTextInputValue('mc_nick').trim();
      const ageRaw = interaction.fields.getTextInputValue('age').trim();
      const about = interaction.fields.getTextInputValue('about').trim();
      const plans = interaction.fields.getTextInputValue('plans').trim();

      if (!/^[a-zA-Z0-9_]{3,16}$/.test(mcNick)) {
        await interaction.reply({
          content: 'Ник в Minecraft должен содержать 3–16 символов (латиница, цифры и _).',
          ephemeral: true,
        });
        return;
      }

      const age = ageRaw && /^\d+$/.test(ageRaw) ? Number(ageRaw) : null;
      const id = crypto.randomUUID();
      const discordTag = interaction.user.username;

      await pool.query(
        `INSERT INTO server_applications
          (id, minecraft_username, discord_tag, discord_user_id, age, about_text, plans_text, pass_type, source, notified_in_discord)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'free_application', 'discord', FALSE)`,
        [id, mcNick, discordTag, interaction.user.id, age, about, plans]
      );

      const confirmEmbed = new EmbedBuilder()
        .setColor(MOSS_COLOR)
        .setTitle('✅ Заявка отправлена!')
        .setDescription(
          `Твоя анкета для ника **\`${mcNick}\`** передана администрации (№ \`${id.slice(0, 8)}\`).\nКак только её рассмотрят, я пришлю тебе уведомление в ЛС!`
        );

      await interaction.reply({ embeds: [confirmEmbed], ephemeral: true });
      if (client.isReady()) void pollNewApplications(client);
      return;
    }

    // 3. Approve / Reject Buttons
    if (interaction.isButton()) {
      const [action, appId] = interaction.customId.split(':');
      if ((action !== 'approve_app' && action !== 'reject_app') || !appId) return;

      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        await interaction.reply({
          content: 'У тебя нет прав для модерации заявок.',
          ephemeral: true,
        });
        return;
      }

      const nextStatus = action === 'approve_app' ? 'approved' : 'rejected';
      const res = await pool.query<AppRow>(
        `UPDATE server_applications
         SET status = $1, reviewed_by = $2, reviewed_at = NOW()
         WHERE id = $3
         RETURNING id, minecraft_username, discord_tag, discord_user_id, age, about_text, plans_text, pass_type, source, created_at`,
        [nextStatus, interaction.user.tag, appId]
      );

      const app = res.rows[0];
      if (!app) {
        await interaction.reply({ content: 'Заявка не найдена.', ephemeral: true });
        return;
      }

      const approved = nextStatus === 'approved';
      let roleStatusText = '—';

      // Automatically grant Discord role when approved
      if (approved && APPROVED_ROLE_ID && interaction.guild) {
        try {
          let member = app.discord_user_id
            ? await interaction.guild.members.fetch(app.discord_user_id).catch(() => null)
            : null;

          if (!member && app.discord_tag) {
            const cleanTag = app.discord_tag.replace(/^@/, '').trim().toLowerCase();
            if (cleanTag.length >= 2) {
              const found = await interaction.guild.members
                .search({ query: cleanTag, limit: 5 })
                .catch(() => null);
              member =
                found?.find(
                  (m) =>
                    m.user.username.toLowerCase() === cleanTag ||
                    m.user.globalName?.toLowerCase() === cleanTag
                ) ?? null;
            }
          }

          if (member) {
            await member.roles.add(APPROVED_ROLE_ID, `Заявка ${app.minecraft_username} одобрена`);
            roleStatusText = `✅ Выдана <@&${APPROVED_ROLE_ID}>`;
          } else {
            roleStatusText = '⚠️ Игрок ещё не на сервере Discord (выдай роль вручную после входа)';
          }
        } catch (roleErr) {
          console.error('Failed to grant role:', roleErr);
          roleStatusText =
            '⚠️ Нет прав выдать роль (проверь, что роль бота выше выдаваемой и есть право Manage Roles)';
        }
      }

      const decidedEmbed = new EmbedBuilder()
        .setColor(approved ? MOSS_COLOR : DANGER_COLOR)
        .setAuthor({
          name: approved ? '✅ ЗАЯВКА ОДОБРЕНА' : '❌ ЗАЯВКА ОТКЛОНЕНА',
        })
        .setTitle(`🧱 ${app.minecraft_username}`)
        .setThumbnail(
          `https://mc-heads.net/avatar/${encodeURIComponent(app.minecraft_username)}/128`
        )
        .addFields(
          {
            name: '👤 Discord',
            value: app.discord_user_id
              ? `<@${app.discord_user_id}> (${app.discord_tag})`
              : app.discord_tag,
            inline: true,
          },
          { name: '🎟️ Тариф', value: passLabel(app.pass_type), inline: true },
          { name: '🛡️ Проверил', value: `<@${interaction.user.id}>`, inline: true },
          ...(approved && APPROVED_ROLE_ID
            ? [{ name: '🎭 Роль в Discord', value: roleStatusText, inline: false }]
            : []),
          { name: '📖 О себе', value: app.about_text.slice(0, 500) || '—' },
          { name: '🏗️ Планы', value: app.plans_text.slice(0, 500) || '—' }
        )
        .setFooter({ text: 'Статус автоматически обновлён на mox.ndze.fun/account' })
        .setTimestamp();

      await interaction.update({ embeds: [decidedEmbed], components: [] });

      // Notify player in DM if submitted from Discord
      if (app.discord_user_id) {
        try {
          const targetUser = await client.users.fetch(app.discord_user_id);
          const dmEmbed = new EmbedBuilder()
            .setColor(approved ? MOSS_COLOR : DANGER_COLOR)
            .setTitle(
              approved
                ? '🌿 Твоя заявка на Мох SMP одобрена!'
                : '❌ Заявка на Мох SMP отклонена'
            )
            .setDescription(
              approved
                ? `Ник **\`${app.minecraft_username}\`** принят на приватный сервер! Подробности и новости — на ${SITE_URL} и в нашем Discord.`
                : `К сожалению, заявка для ника **\`${app.minecraft_username}\`** не была одобрена. Если есть вопросы — напиши администрации в Discord.`
            );
          await targetUser.send({ embeds: [dmEmbed] });
        } catch {
          // User may have DMs closed
        }
      }
      return;
    }

    if (!interaction.isChatInputCommand()) return;

    if (interaction.commandName === 'setup-panel') {
      const targetChannel: TextBasedChannel | null =
        APPLY_CHANNEL_ID
          ? ((await client.channels.fetch(APPLY_CHANNEL_ID).catch(() => null)) as TextBasedChannel | null)
          : interaction.channel;

      if (!targetChannel || !('send' in targetChannel)) {
        await interaction.reply({ content: 'Не удалось найти текстовый канал для плашки.', ephemeral: true });
        return;
      }

      await targetChannel.send(buildApplyPanelPayload());
      await interaction.reply({
        content: `Плашка подачи заявок отправлена в <#${targetChannel.id}>!`,
        ephemeral: true,
      });
      return;
    }

    if (interaction.commandName === 'status') {
      const [usersRes, pendingRes] = await Promise.all([
        pool.query<{ count: string }>('SELECT COUNT(*) AS count FROM users'),
        pool.query<{ count: string }>(
          "SELECT COUNT(*) AS count FROM server_applications WHERE status = 'pending'"
        ),
      ]);

      const embed = new EmbedBuilder()
        .setColor(MOSS_COLOR)
        .setTitle('🌿 Мох SMP — Статус проекта')
        .setDescription(`Сайт и API работают: **${SITE_URL}**`)
        .addFields(
          { name: 'Аккаунтов на сайте', value: usersRes.rows[0]?.count ?? '0', inline: true },
          { name: 'Заявок в ожидании', value: pendingRes.rows[0]?.count ?? '0', inline: true },
          { name: 'Версия сервера', value: 'Ваниль 1.21+', inline: true }
        )
        .setFooter({ text: 'mox.ndze.fun' });

      await interaction.reply({ embeds: [embed] });
      return;
    }

    if (interaction.commandName === 'links') {
      const embed = new EmbedBuilder()
        .setColor(MOSS_COLOR)
        .setTitle('🔗 Полезные ссылки Мох SMP')
        .setDescription(
          [
            `🌐 **Сайт проекта:** ${SITE_URL}`,
            `🎟️ **Проходки и заявки:** ${SITE_URL}/passes`,
            `📦 **Лаунчер Мох (отдельная разработка):** ${SITE_URL}/launcher`,
            `🟣 **Twitch (ndzesignal):** https://www.twitch.tv/ndzesignal`,
            `🔴 **YouTube (@ndzeone):** https://www.youtube.com/@ndzeone`,
            `🎬 **Друг на YouTube (@EZZZLOV):** https://www.youtube.com/@EZZZLOV`,
            `🤝 **Подпроект с Cobra2402:** https://discord.gg/cT5pXzQw93`,
          ].join('\n')
        );

      await interaction.reply({ embeds: [embed] });
      return;
    }

    if (interaction.commandName === 'profile') {
      const username = interaction.options.getString('username', true).trim().toLowerCase();
      const res = await pool.query<{
        username: string;
        display_name: string;
        bio: string;
        favorite_anime: string;
        avatar_filename: string | null;
      }>(
        `SELECT username, display_name, bio, favorite_anime, avatar_filename
         FROM users
         WHERE LOWER(username) = $1 AND is_public = TRUE
         LIMIT 1`,
        [username]
      );

      const user = res.rows[0];
      if (!user) {
        await interaction.reply({
          content: `Профиль \`@${username}\` скрыт или не найден на ${SITE_URL}.`,
          ephemeral: true,
        });
        return;
      }

      const embed = new EmbedBuilder()
        .setColor(MOSS_COLOR)
        .setTitle(`${user.display_name} (@${user.username})`)
        .setURL(`${SITE_URL}/u/${user.username}`)
        .setDescription(user.bio || 'Описание пока не добавлено.')
        .setFooter({ text: `${SITE_URL}/u/${user.username}` });

      if (user.favorite_anime) {
        embed.addFields({ name: '★ Любимое аниме', value: user.favorite_anime, inline: true });
      }
      if (user.avatar_filename) {
        embed.setThumbnail(`${SITE_URL}/avatars/${user.avatar_filename}`);
      }

      await interaction.reply({ embeds: [embed] });
      return;
    }

    if (interaction.commandName === 'applications') {
      const res = await pool.query<AppRow>(
        `SELECT id, minecraft_username, discord_tag, discord_user_id, age, about_text, plans_text, pass_type, source, created_at
         FROM server_applications
         WHERE status = 'pending'
         ORDER BY created_at ASC
         LIMIT 1`
      );

      if (res.rows.length === 0) {
        await interaction.reply({
          content: 'Новых заявок на рассмотрении сейчас нет.',
          ephemeral: true,
        });
        return;
      }

      await interaction.reply(buildReviewCard(res.rows[0]));
    }
  } catch (err) {
    console.error('Interaction error:', err);
    if (interaction.isRepliable() && !interaction.replied && !interaction.deferred) {
      await interaction
        .reply({ content: 'Произошла ошибка при обработке команды.', ephemeral: true })
        .catch(() => {});
    }
  }
});

registerSlashCommands()
  .then(() => client.login(TOKEN))
  .catch((err) => {
    console.error('Failed to start Mox bot:', err);
    process.exit(1);
  });
