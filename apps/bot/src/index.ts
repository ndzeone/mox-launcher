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
const RULES_CHANNEL_ID = process.env.DISCORD_RULES_CHANNEL_ID ?? '';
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
  new SlashCommandBuilder()
    .setName('setup-rules')
    .setDescription('Отправить полные правила сервера и бесплатных проходок в канал правил')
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
      .setLabel('Бесплатные заявки на сайте')
      .setEmoji('🌐')
      .setStyle(ButtonStyle.Link)
      .setURL(`${SITE_URL}/apply`),
    new ButtonBuilder()
      .setLabel('Магазин проходок')
      .setEmoji('🎟️')
      .setStyle(ButtonStyle.Link)
      .setURL(`${SITE_URL}/shop`)
  );

  return { embeds: [embed], components: [row] };
}

function buildRulesPayload() {
  const mainRules = new EmbedBuilder()
    .setColor(MOSS_COLOR)
    .setAuthor({ name: 'Мох SMP · Официальный свод правил', url: `${SITE_URL}/rules` })
    .setTitle('📜 Правила приватного ванильного сервера Мох SMP')
    .setDescription(
      'Наш сервер создан для спокойного, честного и дружелюбного выживания. Заходя на сервер или подавая заявку, ты автоматически соглашаешься соблюдать все пункты ниже.'
    )
    .addFields(
      {
        name: '1. Уважение и общение',
        value:
          '• Запрещены оскорбления, травля, дискриминация, провокации и токсичность в чате, войсе и Discord.\n' +
          '• Запрещён спам, флуд, реклама сторонних проектов и NSFW-контент.\n' +
          '• Уважай решения администрации — спорные ситуации решаются спокойно в тикете.',
      },
      {
        name: '2. Запрет грифа и воровства',
        value:
          '• **Строго запрещены** разрушение чужих построек, кража из сундуков, ловушки и убийство игроков без взаимного согласия.\n' +
          '• Убийство домашних животных/мобов других игроков приравнивается к грифу.\n' +
          '• Случайно сломал чужой блок — восстанови или напиши владельцу.',
      },
      {
        name: '3. Честная ваниль (читы и моды)',
        value:
          '• **Запрещены:** читы, x-ray, авто-кликеры с преимуществом, багоюз, дюпы, фрикамеры для поиска баз и лаг-машины.\n' +
          '• **Разрешены:** моды оптимизации (Sodium, Lithium, Iris, FerriteCore), шейдеры, ресурспаки, ReplayMod и косметика.',
      },
      {
        name: '4. Территории и постройки',
        value:
          '• Не стройся вплотную к чужой базе без согласия соседа (держи дистанцию минимум 150–200 блоков).\n' +
          '• Убирай за собой столбы, коробки из земли и временные фермы.',
      }
    );

  const freePassRules = new EmbedBuilder()
    .setColor(0x52b788)
    .setTitle('🌿 Отдельные правила для бесплатных проходок')
    .setDescription(
      'Бесплатная проходка выдаётся по анкете для активных и адекватных игроков, которым действительно интересен ванильный SMP.'
    )
    .addFields(
      {
        name: '📌 Условия получения и сохранения бесплатной проходки',
        value:
          '• **Честная анкета:** указывай реальный ник Minecraft и свой основной Discord. Заявки в 2–3 слова («просто поиграть») отклоняются.\n' +
          '• **Один человек — один аккаунт:** передача бесплатной проходки другому человеку или твинки запрещены.\n' +
          '• **Испытательный срок 7 дней:** при нарушении правил в первую неделю проходка отзывается без права повторной бесплатной подачи в этом сезоне.\n' +
          '• **Активность:** если игрок не заходил на сервер более 21 дня без предупреждения в Discord, слот может быть освобождён для новых заявок.',
      },
      {
        name: '⚖️ Наказания и апелляции',
        value:
          `• Лёгкие нарушения — предупреждение / откат.\n• Гриф, читы, воровство — перманентный бан без возврата проходки.\n• Полная версия правил и политики: ${SITE_URL}/rules · ${SITE_URL}/sales`,
      }
    )
    .setFooter({ text: 'Мох SMP · Приятной и честной игры!' });

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setLabel('Все правила на сайте')
      .setStyle(ButtonStyle.Link)
      .setURL(`${SITE_URL}/rules`),
    new ButtonBuilder()
      .setLabel('Подать бесплатную заявку')
      .setStyle(ButtonStyle.Link)
      .setURL(`${SITE_URL}/apply`),
    new ButtonBuilder()
      .setLabel('Магазин проходок')
      .setStyle(ButtonStyle.Link)
      .setURL(`${SITE_URL}/shop`)
  );

  return { embeds: [mainRules, freePassRules], components: [row] };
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

async function ensureRulesPosted(c: Client<true>) {
  if (!RULES_CHANNEL_ID) return;
  try {
    const ch = await c.channels.fetch(RULES_CHANNEL_ID);
    if (!ch || !ch.isTextBased() || !('send' in ch)) return;
    const recent = await ch.messages.fetch({ limit: 15 }).catch(() => null);
    const alreadyPosted = recent?.some(
      (m) =>
        m.author.id === c.user.id &&
        m.embeds.some((e) => e.title?.includes('Правила приватного ванильного сервера'))
    );
    if (alreadyPosted) {
      console.log('Rules already present in channel', RULES_CHANNEL_ID);
      return;
    }
    await ch.send(buildRulesPayload());
    console.log('Posted full rules in channel', RULES_CHANNEL_ID);
  } catch (err) {
    console.error('Could not post rules in channel:', err);
  }
}

client.once('ready', async (c) => {
  console.log(`Mox bot logged in as ${c.user.tag}`);
  c.user.setActivity('mox.ndze.fun · Мох SMP', { type: ActivityType.Playing });

  await ensureApplyPanelPosted(c);
  await ensureRulesPosted(c);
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

      // Sync donate_tier to user profile if a paid pass was approved
      if (approved && app.pass_type !== 'free_application') {
        await pool
          .query(
            `UPDATE users
             SET donate_tier = $1
             WHERE id = (SELECT user_id FROM server_applications WHERE id = $2)`,
            [app.pass_type, app.id]
          )
          .catch(() => {});
      }

      // Notify player in DM with a rich, detailed welcome / decision message
      if (app.discord_user_id) {
        try {
          const targetUser = await client.users.fetch(app.discord_user_id);
          const dmEmbed = approved
            ? new EmbedBuilder()
                .setColor(MOSS_COLOR)
                .setAuthor({ name: 'Мох SMP · Приватный ванильный сервер', url: SITE_URL })
                .setTitle('🌿 Добро пожаловать на Мох SMP! Твоя заявка одобрена')
                .setThumbnail(
                  `https://mc-heads.net/avatar/${encodeURIComponent(app.minecraft_username)}/128`
                )
                .setDescription(
                  [
                    `Привет! Администрация одобрила твою заявку на сезон для ника **\`${app.minecraft_username}\`**.`,
                    '',
                    'Тебе открыты каналы участников на сервере Discord, а статус проходки обновлён в личном кабинете на сайте.',
                  ].join('\n')
                )
                .addFields(
                  { name: '🎮 Твой ник в вайтлисте', value: `\`${app.minecraft_username}\``, inline: true },
                  { name: '🎟️ Формат доступа', value: passLabel(app.pass_type), inline: true },
                  { name: '🎭 Роль в Discord', value: roleStatusText, inline: false },
                  {
                    name: '🧭 Что сделать дальше',
                    value:
                      `1. Загляни в канал правил и убедись, что помнишь основные пункты: ${SITE_URL}/rules\n` +
                      `2. Настрой свой профиль игрока (скин, соцсети, любимое аниме) в личном кабинете: ${SITE_URL}/account\n` +
                      `3. По желанию можешь попробовать наш отдельный лаунчер Мох: ${SITE_URL}/launcher`,
                  }
                )
                .setFooter({ text: 'Мох SMP · Уютной и честной игры!' })
                .setTimestamp()
            : new EmbedBuilder()
                .setColor(DANGER_COLOR)
                .setAuthor({ name: 'Мох SMP · Статус заявки', url: SITE_URL })
                .setTitle('❌ Заявка на Мох SMP не одобрена')
                .setDescription(
                  [
                    `К сожалению, заявка для ника **\`${app.minecraft_username}\`** на этот раз была отклонена.`,
                    '',
                    'Обычно это связано с тем, что анкета заполнена слишком кратко или не соответствует правилам бесплатных проходок.',
                  ].join('\n')
                )
                .addFields({
                  name: '📌 Что можно сделать',
                  value:
                    `• Ознакомься с правилами бесплатных проходок: ${SITE_URL}/apply\n` +
                    `• При желании подай более подробную заявку или поддержи проект в магазине проходок: ${SITE_URL}/shop`,
                })
                .setFooter({ text: 'Мох SMP · Если есть вопросы — напиши в Discord' })
                .setTimestamp();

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

    if (interaction.commandName === 'setup-rules') {
      const targetChannel: TextBasedChannel | null =
        RULES_CHANNEL_ID
          ? ((await client.channels.fetch(RULES_CHANNEL_ID).catch(() => null)) as TextBasedChannel | null)
          : interaction.channel;

      if (!targetChannel || !('send' in targetChannel)) {
        await interaction.reply({ content: 'Не удалось найти канал для правил.', ephemeral: true });
        return;
      }

      await targetChannel.send(buildRulesPayload());
      await interaction.reply({
        content: `Полные правила сервера и бесплатных проходок отправлены в <#${targetChannel.id}>!`,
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
