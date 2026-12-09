
import { Bot, webhookCallback } from "grammy";
import { createClient } from "@supabase/supabase-js";

const token = process.env.BOT_TOKEN;
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SECRET_KEY;
const adminTelegramId = Number(process.env.ADMIN_TELEGRAM_ID);

if (
  !token ||
  !supabaseUrl ||
  !supabaseKey ||
  !Number.isSafeInteger(adminTelegramId) ||
  adminTelegramId <= 0
) {
  throw new Error("Missing or invalid environment variables");
}

const supabase = createClient(supabaseUrl, supabaseKey);
const bot = new Bot(token);

function isAdmin(ctx) {
  return ctx.from?.id === adminTelegramId;
}

async function registerLegionary(user) {
  const { error } = await supabase
    .from("legionaries")
    .upsert({
      telegram_id: user.id,
      username: user.username ?? null,
      first_name: user.first_name ?? "Legionary"
    }, { onConflict: "telegram_id" });

  if (error) {
    throw new Error(`Registration error: ${error.message}`);
  }
}

bot.command("start", async (ctx) => {
  await registerLegionary(ctx.from);

  await ctx.reply(
    "🏛️ SESTERTIVS RAID BOT\n\n" +
    "Welcome, Legionary!\n\n" +
    "Commands:\n" +
    "/raid LINK - Create a raid\n" +
    "/classifica - View leaderboard\n\n" +
    "ONE VISION. ONE COMMUNITY. ONE LEGION."
  );
});

bot.command("raid", async (ctx) => {
  await registerLegionary(ctx.from);

  const url = String(ctx.match ?? "").trim();

  if (!/^https:\/\/(www\.)?(x\.com|twitter\.com)\/[^ ]+$/i.test(url)) {
    await ctx.reply("Use: /raid https://x.com/username/status/123456");
    return;
  }

  const { data: raid, error } = await supabase
    .from("raids")
    .insert({
      post_url: url,
      created_by: ctx.from.id
    })
    .select("id")
    .single();

  if (error) {
    console.error("Raid creation error:", error);
    await ctx.reply("Unable to create raid.");
    return;
  }

  await ctx.reply(
    "🏛️ A NEW CALL TO THE LEGION!\n\n" +
    `Raid #${raid.id}\n\n` +
    "Declare your actions below.\n" +
    "Actions will receive points only after admin approval.\n\n" +
    "⚔️ ONE VISION. ONE COMMUNITY. ONE LEGION.",
    {
      reply_markup: {
        inline_keyboard: [
          [{ text: "❤️ LIKE (+1)", callback_data: `raid:${raid.id}:like` }],
          [{ text: "🔁 REPOST (+3)", callback_data: `raid:${raid.id}:repost` }],
          [{ text: "💬 COMMENT (+2)", callback_data: `raid:${raid.id}:comment` }],
          [{ text: "⚔️ OPEN POST ON X", url }]
        ]
      }
    }
  );
});

// Dichiarazione delle azioni da parte dei legionari
bot.callbackQuery(/^raid:(\d+):(like|repost|comment)$/, async (ctx) => {
  const [, raidId, action] = ctx.match;

  try {
    await registerLegionary(ctx.from);

    const { data, error } = await supabase.rpc(
      "register_raid_action",
      {
        p_raid_id: Number(raidId),
        p_telegram_id: ctx.from.id,
        p_action_type: action
      }
    );

    if (error) {
      console.error("RAID ACTION RPC ERROR:", error);
      throw new Error(error.message);
    }

    if (!data) {
      await ctx.answerCallbackQuery({
        text: "You already declared this action!"
      });
      return;
    }

    await ctx.answerCallbackQuery({
      text: "Action submitted for admin review."
    });

  } catch (error) {
    console.error("Raid action error:", error);

    await ctx.answerCallbackQuery({
      text: "Unable to record action. Try again.",
      show_alert: true
    });
  }
});

// PANNELLO AMMINISTRATORE

bot.command("punti", async (ctx) => {
  if (!isAdmin(ctx) || ctx.chat.type !== "private") {
    await ctx.reply("⛔ Access denied.");
    return;
  }

  const parts = String(ctx.match ?? "").trim().split(/\s+/);

  if (parts.length < 3) {
    await ctx.reply(
      "Use:\n/punti TELEGRAM_ID +5 Motivo\n" +
      "/punti TELEGRAM_ID -3 Motivo"
    );
    return;
  }

  const telegramId = Number(parts[0]);
  const points = Number(parts[1]);
  const reason = parts.slice(2).join(" ");

  if (
    !Number.isSafeInteger(telegramId) ||
    telegramId <= 0 ||
    !Number.isInteger(points) ||
    points === 0 ||
    Math.abs(points) > 1000
  ) {
    await ctx.reply("Invalid Telegram ID or points.");
    return;
  }

  try {
    const { data, error } = await supabase.rpc(
      "adjust_legionary_points",
      {
        p_telegram_id: telegramId,
        p_points: points,
        p_reason: reason,
        p_admin_telegram_id: ctx.from.id,
        p_idempotency_key:
          `admin:${ctx.from.id}:${Date.now()}`
      }
    );

    if (error) throw error;

    if (!data) {
      await ctx.reply("Operation already recorded.");
      return;
    }

    await ctx.reply(
      "🏛️ POINTS UPDATED\n\n" +
      `Legionary: ${telegramId}\n` +
      `Adjustment: ${points > 0 ? "+" : ""}${points}\n` +
      `Reason: ${reason}`
    );

  } catch (error) {
    console.error("Points adjustment error:", error);
    await ctx.reply("Unable to update points.");
  }
});

  if (!isAdmin(ctx)) {
    await ctx.reply("⛔ Access denied.");
    return;
  }

  if (ctx.chat.type !== "private") {
    await ctx.reply("Use the admin panel in a private chat with the bot.");
    return;
  }

  const { data, error } = await supabase
    .from("raid_actions")
    .select("id, raid_id, telegram_id, action_type, declared_at")
    .eq("verification_status", "declared")
    .order("declared_at", { ascending: true })
    .limit(10);

  if (error) {
    console.error("Admin panel error:", error);
    await ctx.reply("Unable to load pending actions.");
    return;
  }

  if (!data?.length) {
    await ctx.reply("🏛️ ADMIN PANEL\n\nNo actions are waiting for review.");
    return;
  }

  await ctx.reply(
    `🏛️ SESTERTIVS ADMIN PANEL\n\n` +
    `Pending actions: ${data.length}\n` +
    "Review each declaration below."
  );

  for (const action of data) {
    const points = {
      like: 1,
      repost: 3,
      comment: 2

// PANNELLO AMMINISTRATORE

bot.command("punti", async (ctx) => {
  if (!isAdmin(ctx) || ctx.chat.type !== "private") {
    await ctx.reply("⛔ Access denied.");
    return;
  }

  const parts = String(ctx.match ?? "").trim().split(/\s+/);

  if (parts.length < 3) {
    await ctx.reply(
      "Use:\n/punti TELEGRAM_ID +5 Motivo\n" +
      "/punti TELEGRAM_ID -3 Motivo"
    );
    return;
  }

  const telegramId = Number(parts[0]);
  const points = Number(parts[1]);
  const reason = parts.slice(2).join(" ");

  if (
    !Number.isSafeInteger(telegramId) ||
    telegramId <= 0 ||
    !Number.isInteger(points) ||
    points === 0 ||
    Math.abs(points) > 1000 ||
    reason.length < 3
  ) {
    await ctx.reply("Invalid Telegram ID, points or reason.");
    return;
  }

  try {
    const { data, error } = await supabase.rpc(
      "adjust_legionary_points",
      {
        p_telegram_id: telegramId,
        p_points: points,
        p_reason: reason,
        p_admin_telegram_id: ctx.from.id,
        p_idempotency_key:
          `admin:${ctx.from.id}:${Date.now()}`
      }
    );

    if (error) throw error;

    if (!data) {
      await ctx.reply("Operation already recorded.");
      return;
    }

    await ctx.reply(
      "🏛️ POINTS UPDATED\n\n" +
      `Legionary: ${telegramId}\n` +
      `Adjustment: ${points > 0 ? "+" : ""}${points}\n` +
      `Reason: ${reason}`
    );

  } catch (error) {
    console.error("Points adjustment error:", error);
    await ctx.reply("Unable to update points.");
  }
});

// COMANDO ADMIN
bot.command("admin", async (ctx) => {
  if (!isAdmin(ctx)) {
    await ctx.reply("⛔ Access denied.");
    return;
  }

  if (ctx.chat.type !== "private") {
    await ctx.reply("Use the admin panel in a private chat with the bot.");
    return;
  }

  const { data, error } = await supabase
    .from("raid_actions")
    .select("id, raid_id, telegram_id, action_type, declared_at")
    .eq("verification_status", "declared")
    .order("declared_at", { ascending: true })
    .limit(10);

  if (error) {
    console.error("Admin panel error:", error);
    await ctx.reply("Unable to load pending actions.");
    return;
  }

  if (!data?.length) {
    await ctx.reply("🏛️ ADMIN PANEL\n\nNo actions are waiting for review.");
    return;
  }

  await ctx.reply(
    `🏛️ SESTERTIVS ADMIN PANEL\n\n` +
    `Pending actions: ${data.length}\n` +
    "Review each declaration below."
  );

  for (const action of data) {
    const points = {
      like: 1,
      repost: 3,
      comment: 2
    };

    await ctx.reply(
      `⚔️ ACTION #${action.id}\n\n` +
      `Legionary ID: ${action.telegram_id}\n` +
      `Raid: #${action.raid_id}\n` +
      `Action: ${action.action_type.toUpperCase()}\n` +
      `Potential points: +${points[action.action_type]}\n` +
      `Declared: ${action.declared_at}`,
      {
        reply_markup: {
          inline_keyboard: [
            [
              {
                text: "✅ APPROVE",
                callback_data: `review:${action.id}:verified`
              },
              {
                text: "❌ REJECT",
                callback_data: `review:${action.id}:rejected`
              }
            ]
          ]
        }
      }
    );
  }
});


// APPROVAZIONE E RIFIUTO: SOLO AMMINISTRATORE
bot.callbackQuery(/^review:(\d+):(verified|rejected)$/, async (ctx) => {
  if (!isAdmin(ctx)) {
    await ctx.answerCallbackQuery({
      text: "⛔ Unauthorized.",
      show_alert: true
    });
    return;
  }

  const [, actionId, decision] = ctx.match;

  try {
    const { data, error } = await supabase.rpc(
      "review_raid_action",
      {
        p_action_id: Number(actionId),
        p_decision: decision,
        p_admin_telegram_id: ctx.from.id
      }
    );

    if (error) {
      console.error("Review error:", error);
      throw new Error(error.message);
    }

    if (!data) {
      await ctx.answerCallbackQuery({
        text: "This action has already been reviewed.",
        show_alert: true
      });
      return;
    }

    await ctx.answerCallbackQuery({
      text: decision === "verified"
        ? "✅ Action approved. Points assigned."
        : "❌ Action rejected."
    });

    await ctx.editMessageReplyMarkup({
      inline_keyboard: []
    });

  } catch (error) {
    console.error("Admin review error:", error);

    await ctx.answerCallbackQuery({
      text: "Unable to review this action.",
      show_alert: true
    });
  }
});

// CLASSIFICA
bot.command("classifica", async (ctx) => {
  const { data, error } = await supabase
    .from("legion_leaderboard")
    .select("username, first_name, points, position")
    .order("points", { ascending: false })
    .limit(10);

  if (error) {
    console.error("Leaderboard error:", error);
    await ctx.reply("Unable to load leaderboard.");
    return;
  }

  if (!data?.length) {
    await ctx.reply("The Legion leaderboard is empty.");
    return;
  }

  const ranking = data.map((user) => {
    const name = user.username
      ? "@" + user.username
      : user.first_name;

    return `${user.position}. ${name} — ${user.points} points`;
  });

  await ctx.reply(
    "🏛️ SESTERTIVS LEGION\n" +
    "⚔️ LEADERBOARD\n\n" +
    ranking.join("\n")
  );
});

bot.catch((err) => {
  console.error("Telegram error:", err);
});

export default webhookCallback(bot, "https");
