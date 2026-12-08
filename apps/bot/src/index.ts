import {
  ActionRowBuilder,
  ActivityType,
  ButtonBuilder,
  ButtonStyle,
  Client,
  EmbedBuilder,
  GatewayIntentBits,
  PermissionFlagsBits,
  REST,
  Routes,
  SlashCommandBuilder,
} from 'discord.js';
import { Pool } from 'pg';

const TOKEN = process.env.DISCORD_BOT_TOKEN;
const CLIENT_ID = process.env.DISCORD_CLIENT_ID;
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
    .setDescription('Показать новые заявки на проходку (только для админов)')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
].map((c) => c.toJSON());

function passLabel(passType: string): string {
  switch (passType) {
    case 'tier1':
      return 'Проходка Tier 1 (149 ₽)';
    case 'tier2':
      return 'Резидент Tier 2 (299 ₽)';
    case 'tier3':
      return 'Патрон Tier 3 (599 ₽)';
    default:
      return 'Бесплатная заявка';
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

client.once('ready', (c) => {
  console.log(`Mox bot logged in as ${c.user.tag}`);
  c.user.setActivity('mox.ndze.fun · Мох SMP', { type: ActivityType.Playing });
});

client.on('interactionCreate', async (interaction) => {
  try {
    // Handle Approve / Reject buttons for whitelist applications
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
      const res = await pool.query<{
        minecraft_username: string;
        discord_tag: string;
        pass_type: string;
      }>(
        `UPDATE server_applications
         SET status = $1
         WHERE id = $2
         RETURNING minecraft_username, discord_tag, pass_type`,
        [nextStatus, appId]
      );

      const row = res.rows[0];
      if (!row) {
        await interaction.reply({ content: 'Заявка не найдена.', ephemeral: true });
        return;
      }

      const doneEmbed = new EmbedBuilder()
        .setColor(nextStatus === 'approved' ? MOSS_COLOR : 0xe57373)
        .setTitle(
          nextStatus === 'approved'
            ? `✅ Заявка одобрена: ${row.minecraft_username}`
            : `❌ Заявка отклонена: ${row.minecraft_username}`
        )
        .setDescription(
          `Discord: **${row.discord_tag}**\nТариф: **${passLabel(row.pass_type)}**\nМодератор: <@${interaction.user.id}>`
        )
        .setFooter({ text: 'Статус автоматически обновлён на mox.ndze.fun/account' });

      await interaction.update({ embeds: [doneEmbed], components: [] });
      return;
    }

    if (!interaction.isChatInputCommand()) return;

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
        created_at: Date;
      }>(
        `SELECT username, display_name, bio, favorite_anime, avatar_filename, created_at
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
      const res = await pool.query<{
        id: string;
        minecraft_username: string;
        discord_tag: string;
        age: number | null;
        about_text: string;
        plans_text: string;
        pass_type: string;
        created_at: Date;
      }>(
        `SELECT id, minecraft_username, discord_tag, age, about_text, plans_text, pass_type, created_at
         FROM server_applications
         WHERE status = 'pending'
         ORDER BY created_at ASC
         LIMIT 3`
      );

      if (res.rows.length === 0) {
        await interaction.reply({
          content: 'Новых заявок на рассмотрении сейчас нет.',
          ephemeral: true,
        });
        return;
      }

      const first = res.rows[0];
      const embed = new EmbedBuilder()
        .setColor(MOSS_COLOR)
        .setTitle(`📝 Заявка от ${first.minecraft_username}`)
        .addFields(
          { name: 'Discord', value: first.discord_tag, inline: true },
          { name: 'Возраст', value: first.age ? String(first.age) : '—', inline: true },
          { name: 'Формат', value: passLabel(first.pass_type), inline: true },
          { name: 'О себе', value: first.about_text.slice(0, 500) },
          { name: 'Планы на сезон', value: first.plans_text.slice(0, 500) }
        )
        .setFooter({ text: `Всего в очереди: ${res.rows.length}` });

      const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(`approve_app:${first.id}`)
          .setLabel('Одобрить')
          .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
          .setCustomId(`reject_app:${first.id}`)
          .setLabel('Отклонить')
          .setStyle(ButtonStyle.Danger)
      );

      await interaction.reply({ embeds: [embed], components: [row] });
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
